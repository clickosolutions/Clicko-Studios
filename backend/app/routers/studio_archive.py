"""Authenticated retrieval of current and legacy Studio project files."""

from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.background import BackgroundTask

from ..database import get_db
from ..domain.studios.timeline_editor import JOB_TYPE, PROVIDER
from ..models import LibraryAsset, StudioGenerationJob, User, VideoDirectionRevision
from ..providers.studios import assembly_ffmpeg
from ..security import get_current_user
from ..services.object_storage import get_object_storage
from ..services.studios.compatibility import record_to_contract
from .studios import owned_document

router = APIRouter(prefix="/studios/v1/documents", tags=["studio-archive"])
interchange_router = APIRouter(prefix="/studios/v1/video", tags=["video-timeline"])


@router.get("/{document_id}/files")
def project_files(document_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    contract = record_to_contract(record)
    outputs = {entry.asset_id for entry in contract.exports}
    materials = {entry.id for entry in contract.assets}
    if contract.native_editor_state:
        materials.update(entry.asset_id for entry in contract.native_editor_state.asset_manifest)
        materials.update(entry.asset_id for entry in contract.native_editor_state.font_manifest)
    jobs = db.scalars(select(StudioGenerationJob).where(
        StudioGenerationJob.workspace_id == record.workspace_id,
        StudioGenerationJob.document_id == record.id,
        StudioGenerationJob.provider == assembly_ffmpeg.PROVIDER,
    ))
    deliveries = {}
    for job in jobs:
        materials.update(job.request_payload.get("assemblyChecksums", {}))
        if job.status == "succeeded" and (job.result_payload or {}).get("assetId"):
            deliveries[job.result_payload["assetId"]] = job
    direction_rows = db.scalars(select(VideoDirectionRevision).where(
        VideoDirectionRevision.document_id == record.id,
        VideoDirectionRevision.operation.in_(["claude", "scene", "template", "mix"]),
    ))
    for row in direction_rows:
        materials.update(media["assetId"] for media in row.result.get("media", []))
    identifiers = sorted(outputs | materials)
    rows = {row.id: row for row in db.scalars(select(LibraryAsset).where(
        LibraryAsset.workspace_id == record.workspace_id, LibraryAsset.id.in_(identifiers),
    ))}
    files = []
    for identifier in identifiers:
        row = rows.get(identifier)
        available = False
        if row and row.storage_key and row.lifecycle_status == "active":
            storage = get_object_storage(row.storage_backend or "local")
            available = row.storage_backend not in {"local", None} or storage.exists(row.storage_key)
        files.append({
            "assetId": identifier,
            "title": row.title if row else "Arquivo sem registro",
            "role": "export" if identifier in outputs else "material",
            "available": available,
            "mediaType": row.media_type if row else None,
            **({"interchangeJobId": deliveries[identifier].id,
                "qualityStatus": deliveries[identifier].result_payload.get("quality", {}).get("status")}
               if available and identifier in deliveries else {}),
        })
    return files


@interchange_router.get("/documents/{document_id}/assemblies/{job_id}/interchange", response_model=None)
def assembly_interchange(document_id: str, job_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    from ..services.studios.assembly_interchange import write_bundle

    record = owned_document(db, user.id, document_id)
    job = db.get(StudioGenerationJob, job_id)
    if (not job or job.document_id != record.id or job.workspace_id != record.workspace_id
            or job.provider != assembly_ffmpeg.PROVIDER or job.status != "succeeded"):
        raise HTTPException(404, detail={"code": "assembly_interchange_not_found"})
    temporary = TemporaryDirectory(prefix="clicko-interchange-")
    target = Path(temporary.name) / "sequencia-clicko.zip"
    try:
        write_bundle(db, job, target)
    except (ValueError, FileNotFoundError) as error:
        temporary.cleanup()
        raise HTTPException(409, detail={"code": "assembly_interchange_source_unavailable"}) from error
    except Exception:
        temporary.cleanup()
        raise
    return FileResponse(target, filename=target.name, media_type="application/zip",
                        headers={"Cache-Control": "private, no-store"}, background=BackgroundTask(temporary.cleanup))


@interchange_router.get("/documents/{document_id}/timeline/exports/{job_id}/interchange", response_model=None)
def timeline_interchange(document_id: str, job_id: str, editor: Literal["resolve"] | None = None,
                         db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    from ..services.studios.timeline_interchange import write_bundle

    record = owned_document(db, user.id, document_id)
    job = db.get(StudioGenerationJob, job_id)
    if (not job or job.document_id != record.id or job.workspace_id != record.workspace_id
            or job.job_type != JOB_TYPE or job.provider != PROVIDER or job.status != "succeeded"
            or job.request_payload.get("timelinePreview") or not (job.result_payload or {}).get("assetId")):
        raise HTTPException(404, detail={"code": "timeline_interchange_not_found"})
    temporary = TemporaryDirectory(prefix="clicko-timeline-interchange-")
    target = Path(temporary.name) / "sequencia-clicko.zip"
    try:
        write_bundle(db, job, target, editor=editor)
    except (ValueError, KeyError, FileNotFoundError) as error:
        temporary.cleanup()
        raise HTTPException(409, detail={"code": "timeline_interchange_source_unavailable"}) from error
    except Exception:
        temporary.cleanup()
        raise
    return FileResponse(target, filename=target.name, media_type="application/zip",
                        headers={"Cache-Control": "private, no-store"}, background=BackgroundTask(temporary.cleanup))
