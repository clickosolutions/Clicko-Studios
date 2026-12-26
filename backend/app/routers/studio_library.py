"""Read-through catalog of durable Studio outputs and workspace-scoped folders."""

from datetime import UTC, datetime
from typing import Literal
from pathlib import PurePosixPath
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from pydantic import Field, field_validator
from starlette.responses import StreamingResponse
from starlette.background import BackgroundTask
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.datastructures import Headers

from ..database import get_db
from ..domain.studios.contracts import StudioContract
from ..models import (
    CreativeDocument,
    LibraryAsset,
    Membership,
    StudioGenerationJob,
    StudioLibraryFolder,
    StudioLibraryParent,
    StudioLibraryPlacement,
    User,
    WorkspaceResource,
    utcnow,
)
from ..security import get_current_user
from ..services.object_storage import get_object_storage, normalize_key
from ..services.studios.craft import scoped_asset
from ..services.library_catalog import folder_in_scope, lock_catalog
from .assets import (download_asset, stage_upload, uploaded_asset as new_asset, assert_access,
                     settings, MAX_UPLOAD_BYTES, object_key)
from ..services.object_storage import sha256_file


async def store_uploaded_asset(db, user, workspace_id, title, tags, file, *, library_upload, folder_id=None,
                               explicit_copy=False):
    assert_access(db, user.id, workspace_id)
    media_type = file.content_type or "application/octet-stream"
    storage = get_object_storage(settings=settings)
    async with stage_upload(file, media_type, MAX_UPLOAD_BYTES) as staged:
        if not staged.stat().st_size:
            raise HTTPException(422, "Arquivo vazio.")
        lock_catalog(db, workspace_id)
        folder_in_scope(db, workspace_id, folder_id)
        if not explicit_copy and db.scalar(select(LibraryAsset.id).where(
            LibraryAsset.workspace_id == workspace_id, LibraryAsset.lifecycle_status == "active",
            LibraryAsset.object_metadata["libraryUpload"].as_boolean().is_(True),
            LibraryAsset.checksum_sha256 == sha256_file(staged),
        )):
            raise HTTPException(409, "Arquivo já enviado. Confira a Biblioteca ou a lixeira.")
        stored = storage.put_file(staged, key=object_key(workspace_id, "raw", staged.suffix),
                                  media_type=media_type, metadata={"workspace-id": workspace_id, "source": "user-upload"})
    item = new_asset(workspace_id, title, tags, stored)
    item.object_metadata = {**stored.metadata, "libraryUpload": True, "libraryOwner": user.name, "libraryOwnerId": user.id}
    try:
        db.add(item)
        db.flush()
        if folder_id:
            db.add(StudioLibraryPlacement(asset_id=item.id, folder_id=folder_id))
        db.flush()
    except Exception:
        db.rollback()
        storage.delete(stored.key)
        raise
    # A lost commit acknowledgement must not destroy a potentially committed object.
    db.commit()
    db.refresh(item)
    return item

router = APIRouter(prefix="/studios/v1/library", tags=["studio-library"])
Kind = Literal["image", "video"]
OPERATIONS = {"generate_image", "edit_image", "generate_video", "edit_video"}


class FolderName(StudioContract):
    name: str = Field(min_length=1, max_length=80)
    parent_id: str | None = Field(None, max_length=36)


class TrashChange(StudioContract):
    trashed: bool


class PurgeConfirmation(StudioContract):
    confirm: Literal["DELETE"]
    updated_at: datetime


class Placement(StudioContract):
    folder_id: str | None = Field(max_length=36)


class Details(Placement):
    title: str = Field(min_length=1, max_length=240)
    caption: str = Field(default="", max_length=300)
    category: str = Field(default="", max_length=60)
    linked_project: str | None = Field(None, max_length=120)
    linked_campaign: str | None = Field(None, max_length=120)
    linked_client: str | None = Field(None, max_length=120)
    labels: list[str] = Field(default_factory=list, max_length=20)

    @field_validator("labels")
    @classmethod
    def clean_labels(cls, labels):
        unique = {}
        for value in labels:
            label = " ".join(value.split())
            if not label or len(label) > 40 or "," in label:
                raise ValueError("Etiqueta inválida")
            unique.setdefault(label.casefold(), label)
        return list(unique.values())


def workspace(request, db, user):
    scope = getattr(request.state, "studio_workspace_id", None)
    memberships = select(Membership.workspace_id).where(Membership.user_id == user.id)
    if scope:
        memberships = memberships.where(Membership.workspace_id == scope)
    else:
        memberships = memberships.where(Membership.workspace_id == request.query_params.get("workspace_id"))
    result = db.scalar(memberships)
    if not result:
        raise HTTPException(404, "Ambiente não encontrado.")
    return result


def origin(asset, job, user_id):
    metadata = asset.object_metadata or {}
    tags = asset.tags or []
    source = next((tag[9:] for tag in tags if tag.startswith("document:")), None)
    result = metadata.get("result") or {}
    document_id = result.get("documentId") or metadata.get("documentId") or source
    revision = result.get("documentRevision") or metadata.get("documentRevision")
    if metadata.get("craftImmutable") is True and ("clicko-video-export" in tags
            or metadata.get("craftRender") is True or metadata.get("provider") == "clicko.pillow-local-v1"):
        return "export", document_id, revision, None, None
    if "private-review" in tags:
        # Discoverable only by the requester. Playback remains behind the
        # original review workflow and its consent/identity binding checks.
        if (job and job.status == "succeeded" and job.requested_by == user_id
                and (job.result_payload or {}).get("assetId") == asset.id):
            prefixes = {"appearance_image": "department-appearance:", "avatar_video": "department-avatar:"}
            prefix = prefixes.get(job.job_type)
            if prefix and job.correlation_id.startswith(prefix):
                return "generated", None, revision, job.id, job.correlation_id.removeprefix(prefix)
        return None
    if job and job.status == "succeeded" and (job.result_payload or {}).get("assetId") == asset.id:
        data = job.request_payload or {}
        operation = (data.get("input") or {}).get("operation")
        if ((job.job_type in {"editing_ai", "editing_gemini"} and operation in OPERATIONS)
                or (job.job_type == "external_call" and metadata.get("generatedByAI") is True)
                or (job.job_type == "scene_generation" and "studio-generated-scene" in tags)):
            return "generated", job.document_id or document_id, revision or data.get("documentRevision"), job.id, None
    # Accepted local diffusion scenes can carry the asset in a decision receipt
    # rather than the top-level result. Their trusted storage metadata is explicit.
    if "studio-generated-scene" in tags and metadata.get("derivation") == "local_diffusion":
        return "generated", document_id, revision, None, None
    return None


def origins(db, scope, rows, user_id):
    job_ids = {job_id for row in rows if isinstance(job_id := (row.object_metadata or {}).get("generationJobId"), str)}
    jobs = {job.id: job for job in db.scalars(select(StudioGenerationJob).where(
        StudioGenerationJob.workspace_id == scope, StudioGenerationJob.id.in_(job_ids),
    ))} if job_ids else {}
    return [(row, info) for row in rows
            if (info := origin(row, jobs.get((row.object_metadata or {}).get("generationJobId")), user_id)) is not None]


def editor(document, kind, source, review):
    if not document:
        return None
    contract = document.canonical_document or document.document or {}
    if kind == "image" and contract.get("contentType") not in {"visual", "carousel"}:
        return None
    if kind == "video" and contract.get("contentType") not in {"video", "presenter"}:
        return None
    composition = contract.get("composition") or {}
    pages = composition.get("pages") or []
    native = contract.get("nativeEditorState") or {}
    if (kind == "video" and not native and len(pages) == 1 and composition.get("mediaTimeline")
            and pages[0].get("layers") and all(
                (layer.get("properties") or {}).get("schemaVersion") == "studio.local-layer.v1"
                for layer in pages[0]["layers"]
            )):
        return "motion"
    if kind == "image" and (source == "export" or review == "passed") and not native and len(pages) == 1 and all(
        (layer.get("properties") or {}).get("schemaVersion") == "studio.local-layer.v1"
        for layer in pages[0].get("layers", [])
    ):
        return "composition"
    if kind == "image" and native and (source == "export" or review == "passed"):
        return "native-image"
    return kind


def folder_out(row, parent=None):
    return {"id": row.id, "name": row.name, "parentId": parent}


def timestamp(value):
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def display_fields(asset):
    metadata = asset.object_metadata or {}
    return {"id": asset.id, "title": metadata.get("libraryTitle") or asset.title,
            "caption": metadata.get("libraryCaption") or "", "createdAt": timestamp(asset.created_at),
            "updatedAt": timestamp(asset.updated_at), "ownerName": metadata.get("libraryOwner"),
            "labels": metadata.get("libraryLabels", []),
            "mediaType": asset.media_type, "sizeBytes": asset.size_bytes,
            "category": metadata.get("libraryCategory") or "", "linkedClient": metadata.get("libraryClient"),
            "linkedProject": metadata.get("libraryProject"), "linkedCampaign": metadata.get("libraryCampaign"),
            "trashed": bool(metadata.get("libraryTrash"))}


def folder_lookup(db, scope):
    return dict(db.execute(select(StudioLibraryPlacement.asset_id, StudioLibraryPlacement.folder_id)
        .join(StudioLibraryFolder).where(StudioLibraryFolder.workspace_id == scope)).all())


def update_details(db, scope, asset, data):
    title = data.title.strip()
    if not title:
        raise HTTPException(422, "Informe o título do arquivo.")
    lock_catalog(db, scope)
    db.refresh(asset, with_for_update=True)
    asset.object_metadata = {**asset.object_metadata, "libraryTitle": title, "libraryCaption": data.caption.strip()}
    # Opaque workspace labels, not grants or changes to the original creative document.
    # Never mix user labels with trusted Studio lineage and review tags.
    if "labels" in data.model_fields_set:
        asset.object_metadata = {**asset.object_metadata, "libraryLabels": data.labels}
    for key, field in (("libraryCategory", "category"), ("libraryProject", "linked_project"),
                       ("libraryCampaign", "linked_campaign"), ("libraryClient", "linked_client")):
        if field in data.model_fields_set:
            asset.object_metadata = {**asset.object_metadata, key: (getattr(data, field) or "").strip() or None}
    return save_placement(db, scope, asset, data.folder_id) | display_fields(asset)


def ad_kits(request, db, scope):
    """Only project the names of kits in this signed client scope, never the full brief."""
    if not getattr(request.state, "library_video_access", False):
        return {}
    lookup = {}
    kits = db.scalars(select(WorkspaceResource.payload).where(
        WorkspaceResource.workspace_id == scope, WorkspaceResource.kind == "ad_material_kit"))
    for kit in kits:
        for material in kit.get("materials", []):
            if material.get("assetId") and kit.get("name"):
                lookup.setdefault(material["assetId"], set()).add(kit["name"])
    return {key: sorted(names) for key, names in lookup.items()}


def allowed_upload(asset, kits):
    meta = asset.object_metadata or {}
    if "private-review" in (asset.tags or []) or meta.get("rightsStatus") == "restricted":
        return False
    return meta.get("libraryUpload") is True or (
        asset.id in kits and meta.get("craftImmutable") is True and bool(meta.get("uploadedBy"))
        and bool(meta.get("sourceFilename")) and bool(asset.checksum_sha256)
        and (asset.storage_key or "").startswith(asset.workspace_id + "/")
        and (asset.media_type or "").startswith(("image/", "video/", "audio/", "application/pdf", "text/plain")))


def upload_out(asset, folder_id):
    mime = asset.media_type or ""
    kind = "image" if mime.startswith("image/") else "video" if mime.startswith("video/") else "file"
    return {**display_fields(asset), "folderId": folder_id, "kind": kind, "source": "upload",
            "studioMaterial": not bool((asset.object_metadata or {}).get("libraryUpload"))}


@router.get("/uploads")
def uploads(request: Request, trash: bool = False,
            db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    positions = folder_lookup(db, scope)
    kits = ad_kits(request, db, scope)
    rows = db.scalars(select(LibraryAsset).where(
        LibraryAsset.workspace_id == scope, LibraryAsset.lifecycle_status == "active",
        or_(LibraryAsset.object_metadata["libraryUpload"].as_boolean().is_(True), LibraryAsset.id.in_(list(kits))),
    ).order_by(LibraryAsset.created_at.desc(), LibraryAsset.id))
    return [upload_out(row, positions.get(row.id)) | {"adKits": kits.get(row.id, [])} for row in rows
            if allowed_upload(row, kits) and bool((row.object_metadata or {}).get("libraryTrash")) == trash]


@router.post("/uploads", status_code=201)
async def upload(request: Request, file: UploadFile = File(...), folder_id: str | None = Form(None, max_length=36),
                 db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    folder_in_scope(db, scope, folder_id)
    file_name = (file.filename or "").replace("\\", "/").rsplit("/", 1)[-1]
    title = file_name.rsplit(".", 1)[0].strip()[:240] or "Arquivo sem título"
    try:
        asset = await store_uploaded_asset(db, user, scope, title, "", file, library_upload=True, folder_id=folder_id)
    except HTTPException as exc:
        messages = {413: "O arquivo ultrapassa o limite de 20 MB.", 415: "Formato de arquivo não aceito.",
                    422: "O conteúdo do arquivo não corresponde ao formato informado."}
        raise HTTPException(exc.status_code, messages.get(exc.status_code, exc.detail)) from exc
    return upload_out(asset, folder_id)


def uploaded_asset(request, db, scope, asset_id):
    try:
        asset = scoped_asset(db, scope, asset_id)
    except ValueError as exc:
        raise HTTPException(404, "Arquivo não encontrado.") from exc
    if not allowed_upload(asset, {}) and not allowed_upload(asset, ad_kits(request, db, scope)):
        raise HTTPException(404, "Arquivo não encontrado.")
    return asset


@router.get("/uploads/{asset_id}/content")
def uploaded_content(asset_id: str, request: Request, download: bool = Query(False),
                     db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    asset = uploaded_asset(request, db, workspace(request, db, user), asset_id)
    inline = asset.media_type in {"image/png", "image/jpeg", "image/webp", "video/mp4", "application/pdf",
                                  "audio/wav", "audio/x-wav", "audio/flac", "audio/mpeg", "text/plain"}
    return media_response(asset, db, user, download or not inline, request)


@router.put("/uploads/{asset_id}/details")
def uploaded_details(asset_id: str, data: Details, request: Request,
                     db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    return update_details(db, scope, uploaded_asset(request, db, scope, asset_id), data)


@router.put("/uploads/{asset_id}/folder")
def uploaded_placement(asset_id: str, data: Placement, request: Request,
                       db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    asset = uploaded_asset(request, db, scope, asset_id)
    lock_catalog(db, scope)
    db.refresh(asset, with_for_update=True)
    return save_placement(db, scope, asset, data.folder_id)


@router.get("/folders")
def folders(request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    return [folder_out(row, parent) for row, parent in db.execute(select(
        StudioLibraryFolder, StudioLibraryParent.parent_id
    ).outerjoin(StudioLibraryParent, StudioLibraryParent.folder_id == StudioLibraryFolder.id).where(
        StudioLibraryFolder.workspace_id == scope,
    ).order_by(StudioLibraryFolder.name_key, StudioLibraryFolder.id))]


@router.post("/folders", status_code=201)
def create_folder(
    data: FolderName, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    scope = workspace(request, db, user)
    return write_folder(db, scope, data)


@router.put("/folders/{folder_id}")
def change_folder(folder_id: str, data: FolderName, request: Request,
                  db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return write_folder(db, workspace(request, db, user), data, folder_id)


def write_folder(db, scope, data, folder_id=None):
    lock_catalog(db, scope)
    folder_in_scope(db, scope, folder_id)
    folder_in_scope(db, scope, data.parent_id)
    seen = {folder_id}
    ancestor = data.parent_id
    while ancestor is not None:
        if ancestor in seen:
            raise HTTPException(409, "A pasta não pode ficar dentro dela mesma ou de uma subpasta.")
        seen.add(ancestor)
        edge = db.get(StudioLibraryParent, ancestor)
        ancestor = edge.parent_id if edge else None
    name = " ".join(data.name.split())
    if not name:
        raise HTTPException(422, "Informe o nome da pasta.")
    row = db.get(StudioLibraryFolder, folder_id) if folder_id else StudioLibraryFolder(workspace_id=scope)
    row.name = name
    row.name_key = name.casefold() if not data.parent_id else f"{data.parent_id}:{name.casefold()}"[:240]
    db.add(row)
    try:
        db.flush()
        link = db.get(StudioLibraryParent, row.id)
        if data.parent_id:
            if link:
                link.parent_id = data.parent_id
            else:
                db.add(StudioLibraryParent(folder_id=row.id, parent_id=data.parent_id))
        elif link:
            db.delete(link)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Já existe uma pasta com esse nome.") from exc
    return folder_out(row, data.parent_id)


@router.delete("/folders/{folder_id}")
def delete_folder(folder_id: str, request: Request,
                  db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    lock_catalog(db, scope)
    folder_in_scope(db, scope, folder_id)
    if (db.scalar(select(StudioLibraryParent.folder_id).where(StudioLibraryParent.parent_id == folder_id))
            or db.scalar(select(StudioLibraryPlacement.asset_id).where(StudioLibraryPlacement.folder_id == folder_id))):
        raise HTTPException(409, "Mova os arquivos e subpastas antes de excluir esta pasta.")
    link = db.get(StudioLibraryParent, folder_id)
    if link:
        db.delete(link)
        db.flush()
    db.delete(db.get(StudioLibraryFolder, folder_id))
    db.commit()
    return {"id": folder_id}


@router.get("/creations/{kind}")
def creations(kind: Kind, request: Request, trash: bool = False,
              db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    rows = db.scalars(select(LibraryAsset).where(
        LibraryAsset.workspace_id == scope, LibraryAsset.asset_type == kind,
        LibraryAsset.media_type.startswith(kind + "/"), LibraryAsset.storage_key.startswith(scope + "/"),
        LibraryAsset.checksum_sha256.is_not(None),
        LibraryAsset.lifecycle_status == "active",
        or_(LibraryAsset.object_metadata["craftImmutable"].as_boolean().is_(True),
            LibraryAsset.object_metadata["generationJobId"].as_string().is_not(None)),
    ).order_by(LibraryAsset.created_at.desc(), LibraryAsset.id)).all()
    items = origins(db, scope, rows, user.id)
    ids = {info[1] for _, info in items if info[1]}
    docs = {doc.id: doc for doc in db.scalars(select(CreativeDocument).where(
        CreativeDocument.workspace_id == scope, CreativeDocument.id.in_(ids),
    ))} if ids else {}
    project_ids = {info[4] for _, info in items if info[4]}
    projects = set(db.scalars(select(WorkspaceResource.id).where(
        WorkspaceResource.workspace_id == scope, WorkspaceResource.kind == "studio_department",
        WorkspaceResource.id.in_(project_ids),
    ))) if project_ids else set()
    placements = folder_lookup(db, scope)
    kits = ad_kits(request, db, scope)
    result = []
    for asset, (source, document_id, revision, job_id, project_id) in items:
        if bool((asset.object_metadata or {}).get("libraryTrash")) != trash:
            continue
        document = docs.get(document_id)
        review = (asset.object_metadata or {}).get("visualReview")
        private = "private-review" in (asset.tags or [])
        result.append({**display_fields(asset), "kind": kind, "source": source, "folderId": placements.get(asset.id),
                       "adKits": [] if private else kits.get(asset.id, []),
                       "documentId": document.id if document else None,
                       "documentTitle": document.title if document else None,
                       "revision": revision, "jobId": job_id,
                       "projectId": project_id if project_id in projects else None, "privateReview": private,
                       "review": review if isinstance(review, str) else None,
                       "editor": editor(document, kind, source, review)})
    return result


def creation(db, scope, kind, asset_id, user_id):
    try:
        asset = scoped_asset(db, scope, asset_id)
    except ValueError as exc:
        raise HTTPException(404, "Criação não encontrada.") from exc
    if (asset.asset_type != kind or not (asset.media_type or "").startswith(kind + "/")
            or not origins(db, scope, [asset], user_id)):
        raise HTTPException(404, "Criação não encontrada.")
    return asset


@router.get("/creations/{kind}/{asset_id}/content")
def content(kind: Kind, asset_id: str, request: Request, download: bool = Query(False),
            db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    asset = creation(db, workspace(request, db, user), kind, asset_id, user.id)
    if "private-review" in (asset.tags or []):
        raise HTTPException(404, "Abra o projeto para revisar esta criação.")
    return media_response(asset, db, user, download, request)


def media_response(asset, db, user, download, request):
    if asset.storage_backend == "s3":
        # Stream after scope/review checks. Never redirect a bridge request to the bucket.
        storage = get_object_storage("s3")
        normalize_key(asset.storage_key)
        params = {"Bucket": storage.bucket, "Key": asset.storage_key}
        byte_range = request.headers.get("range")
        if byte_range and byte_range.startswith("bytes=") and "," not in byte_range:
            params["Range"] = byte_range
        try:
            result = storage.client.get_object(**params)
        except storage.client_error as exc:
            code = exc.response.get("Error", {}).get("Code")
            status = 416 if code == "InvalidRange" else 404 if code in {"NoSuchKey", "404"} else 503
            raise HTTPException(status, "Arquivo indisponível no armazenamento.") from exc
        body = result["Body"]
        response = StreamingResponse(body.iter_chunks(chunk_size=256 * 1024),
                                     status_code=206 if result.get("ContentRange") else 200,
                                     media_type=asset.media_type or "application/octet-stream",
                                     background=BackgroundTask(body.close))
        response.headers["accept-ranges"] = "bytes"
        if result.get("ContentRange"):
            response.headers["content-range"] = result["ContentRange"]
    else:
        response = download_asset(asset.id, db, user)
    if download:
        suffix = PurePosixPath(asset.storage_key).suffix
        name = display_fields(asset)["title"].replace("/", "_").replace("\\", "_")
        if not name.lower().endswith(suffix.lower()):
            name += suffix
        response.headers["content-disposition"] = "attachment; filename*=UTF-8''" + quote(name, safe="")
    response.headers["x-content-type-options"] = "nosniff"
    if not download and response.status_code != 307:
        response.headers["content-disposition"] = "inline"
    response.headers["cache-control"] = "private, no-store"
    return response


@router.put("/creations/{kind}/{asset_id}/folder")
def move(kind: Kind, asset_id: str, data: Placement, request: Request,
         db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    asset = creation(db, scope, kind, asset_id, user.id)
    lock_catalog(db, scope)
    db.refresh(asset, with_for_update=True)
    return save_placement(db, scope, asset, data.folder_id)


@router.put("/creations/{kind}/{asset_id}/details")
def creation_details(kind: Kind, asset_id: str, data: Details, request: Request,
                     db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    return update_details(db, scope, creation(db, scope, kind, asset_id, user.id), data)


@router.put("/uploads/{asset_id}/trash")
def trash_upload(asset_id: str, data: TrashChange, request: Request,
                 db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    return set_trash(db, scope, uploaded_asset(request, db, scope, asset_id), data)


@router.put("/creations/{kind}/{asset_id}/trash")
def trash_creation(kind: Kind, asset_id: str, data: TrashChange, request: Request,
                   db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    return set_trash(db, scope, creation(db, scope, kind, asset_id, user.id), data)


def set_trash(db, scope, asset, data):
    # Catalog-only removal: dependent documents, reviews and durable URLs remain valid.
    lock_catalog(db, scope)
    db.refresh(asset, with_for_update=True)
    if data.trashed and asset.legal_hold:
        raise HTTPException(409, "Este material está protegido por retenção.")
    if "private-review" in (asset.tags or []):
        raise HTTPException(409, "Gerencie esta revisão no projeto de origem.")
    asset.object_metadata = {**asset.object_metadata, "libraryTrash": data.trashed}
    return save_placement(db, scope, asset, None) | {"trashed": data.trashed}


@router.post("/uploads/{asset_id}/purge")
def purge_upload(asset_id: str, data: PurgeConfirmation, request: Request,
                 db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    return purge_file(db, scope, uploaded_asset(request, db, scope, asset_id), data)


@router.post("/creations/{kind}/{asset_id}/purge")
def purge_creation(kind: Kind, asset_id: str, data: PurgeConfirmation, request: Request,
                   db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    return purge_file(db, scope, creation(db, scope, kind, asset_id, user.id), data)


def purge_file(db, scope, asset, data):
    from ..services.studios.identity_deletion import _collect_external_references, _referenced_assets
    lock_catalog(db, scope)
    db.refresh(asset, with_for_update=True)
    meta = asset.object_metadata or {}
    if asset.lifecycle_status != "active" or meta.get("libraryTrash") is not True:
        raise HTTPException(409, "Somente arquivos na lixeira podem ser excluídos definitivamente.")
    if timestamp(asset.updated_at) != data.updated_at:
        raise HTTPException(409, "O arquivo mudou. Atualize a Biblioteca antes de confirmar.")
    if asset.legal_hold or "private-review" in (asset.tags or []) or meta.get("craftImmutable"):
        raise HTTPException(409, "Arquivo protegido por retenção ou pelo histórico do Studio.")
    if not asset.storage_key or not asset.storage_key.startswith(scope + "/"):
        raise HTTPException(409, "Não foi possível validar o armazenamento do arquivo.")
    ids = {asset.id}
    resources = db.scalars(select(WorkspaceResource.payload).where(WorkspaceResource.workspace_id == scope))
    if (asset.campaign_id or asset.content_id or any(meta.get(k) for k in ("libraryProject","libraryCampaign"))
            or any(_referenced_assets(payload, ids) for payload in resources)
            or _collect_external_references(db, workspace_id=scope, candidate_ids=ids,
                                            identity_version_ids=set(), voice_version_ids=set())):
        raise HTTPException(409, "Arquivo em uso. Verifique os vínculos com projetos, anúncios ou campanhas.")
    storage = get_object_storage(asset.storage_backend or "local")
    key = asset.storage_key
    try:
        db.delete(asset)
        db.flush()
        db.commit()
        storage.delete(key)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "O arquivo ainda possui vínculos.") from exc
    except Exception as exc:
        db.rollback()
        raise HTTPException(503, "Não foi possível concluir a exclusão. Atualize a Biblioteca e tente novamente.") from exc
    return {"deleted": True}


@router.post("/uploads/{asset_id}/duplicate", status_code=201)
async def duplicate_upload(asset_id: str, request: Request, db: Session = Depends(get_db),
                           user: User = Depends(get_current_user)):
    scope = workspace(request, db, user)
    asset = uploaded_asset(request, db, scope, asset_id)
    if not (asset.object_metadata or {}).get("libraryUpload"):
        raise HTTPException(409, "O original do anúncio permanece vinculado ao Studio.")
    if asset.legal_hold or asset.object_metadata.get("libraryTrash"):
        raise HTTPException(409, "Este arquivo não pode ser duplicado.")
    storage = get_object_storage(asset.storage_backend)
    folder_id = folder_lookup(db, scope).get(asset_id)
    try:
        with storage.materialize(asset.storage_key) as path, path.open("rb") as data:
            file = UploadFile(data, headers=Headers({"content-type": asset.media_type}))
            copy = await store_uploaded_asset(db, user, scope, ("Cópia de " + display_fields(asset)["title"])[:240],
                                              "", file, library_upload=True, folder_id=folder_id, explicit_copy=True)
    except FileNotFoundError as exc:
        raise HTTPException(404, "Original indisponível no armazenamento.") from exc
    return upload_out(copy, folder_id)


def save_placement(db, scope, asset, folder_id):
    folder_in_scope(db, scope, folder_id)
    asset.updated_at = utcnow()
    position = db.get(StudioLibraryPlacement, asset.id)
    if folder_id is None:
        if position:
            db.delete(position)
    elif position:
        position.folder_id = folder_id
    else:
        db.add(StudioLibraryPlacement(asset_id=asset.id, folder_id=folder_id))
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A pasta mudou. Atualize a Biblioteca e tente novamente.") from exc
    return {"id": asset.id, "folderId": folder_id, "updatedAt": timestamp(asset.updated_at)}
