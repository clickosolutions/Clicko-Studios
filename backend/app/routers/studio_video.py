"""Video-only canonical timeline boundary, reusing Clicko's session and jobs."""

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from PIL import Image, UnidentifiedImageError
from pydantic import UUID4, ValidationError
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..domain.studios.timeline_editor import (
    TimelineChangeRequest, TimelineObservationRequest, TimelineRenderRequest, TimelineSimulateRequest,
)
from ..domain.studios.video_assembly import AssemblyRenderRequest
from ..models import User
from ..providers.studios import assembly_ffmpeg
from ..providers.studios.timeline_ffmpeg import probe
from ..security import get_current_user
from ..services.object_storage import get_object_storage
from ..services.studios import scene_exchange, timeline_direction, timeline_editor
from ..services.studios.media_storage import scoped_asset
from ..services.studios.jobs import enqueue_job_task, job_out
from .studios import owned_document

router = APIRouter(prefix="/studios/v1/video", tags=["video-timeline"])


def failure(error):
    code = str(error)
    return HTTPException(409 if "conflict" in code else 503 if "unavailable" in code else 422, detail={"code": code})


@router.get("/capabilities")
def capabilities(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return {**timeline_direction.capabilities(db), "sceneExchange": {"tools": scene_exchange.tool_transports()}}


@router.get("/art-studies/{reference}")
def art_study(reference: str, decision: str | None = None, at_ms: int | None = Query(None, ge=0),
              user: User = Depends(get_current_user)):
    from ..services.studios.sol_art import consult
    return consult(reference, decision, at_ms)


@router.get("/motion-guides")
def motion_guides(query: str = Query(default="", max_length=300),
                  guide_id: str | None = Query(default=None, max_length=90),
                  user: User = Depends(get_current_user)):
    from ..services.studios.motion_guidance import consult
    return consult(query, guide_id)


@router.get("/library")
def video_library(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    from sqlalchemy import select

    from ..models import LibraryAsset, Membership
    from .assets import asset_out

    membership = db.scalar(select(Membership).where(Membership.user_id == user.id))
    rows = db.scalars(
        select(LibraryAsset)
        .where(
            LibraryAsset.workspace_id == membership.workspace_id,
            LibraryAsset.asset_type == "video",
            LibraryAsset.lifecycle_status == "active",
        )
        .order_by(LibraryAsset.created_at.desc())
        .limit(500)
    ).all()
    return [asset_out(row) for row in rows if "clicko-video-export" in (row.tags or [])]


@router.get("/library/{asset_id}/content")
def video_content(
    asset_id: str, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    from sqlalchemy import select

    from ..models import Membership
    from .assets import download_asset

    membership = db.scalar(select(Membership).where(Membership.user_id == user.id))
    try:
        asset = scoped_asset(db, membership.workspace_id, asset_id)
    except ValueError as error:
        raise HTTPException(404, "Vídeo não encontrado.") from error
    if "clicko-video-export" not in (asset.tags or []) and (asset.object_metadata or {}).get("editorialPreview") is not True:
        raise HTTPException(404, "Vídeo não encontrado.")
    response = download_asset(asset_id, db, user)
    if not request.query_params.get("download") and response.status_code != 307:
        response.headers["content-disposition"] = 'inline; filename="clicko-video.mp4"'
    return response


@router.get("/assets/{asset_id}/probe")
def media_probe(
    asset_id: str, workspace_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    from .assets import assert_access

    assert_access(db, user.id, workspace_id)
    try:
        asset = scoped_asset(db, workspace_id, asset_id)
        with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as path:
            if (asset.media_type or "").startswith("image/"):
                try:
                    with Image.open(path) as image:
                        width, height, codec = image.width, image.height, image.format
                        image.verify()
                except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
                    raise ValueError("timeline_image_probe_failed") from error
                return {"assetId": asset.id, "durationSeconds": None, "streams": [
                    {"codec_type": "video", "codec_name": (codec or "").lower(), "width": width, "height": height},
                ]}
            info = probe(path)
        return {
            "assetId": asset.id,
            "durationSeconds": float(info["format"]["duration"]),
            "streams": [
                {k: stream[k] for k in ("codec_type", "codec_name", "width", "height", "sample_rate") if k in stream}
                for stream in info["streams"]
            ],
        }
    except ValueError as error:
        raise failure(error) from error


@router.get("/documents/{document_id}/timeline")
def get_timeline(document_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    try:
        return timeline_direction.inspect(db, owned_document(db, user.id, document_id))
    except ValueError as error:
        raise failure(error) from error


@router.put("/documents/{document_id}/timeline")
def save_timeline(
    document_id: str,
    request: TimelineChangeRequest,
    key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    try:
        return timeline_editor.apply_edit(db, owned_document(db, user.id, document_id), request, user, key)
    except ValueError as error:
        db.rollback()
        raise failure(error) from error


@router.get("/documents/{document_id}/timeline/report")
def timeline_report(
    document_id: str,
    limit: int = Query(default=50, ge=1, le=200),
    revision: int | None = Query(default=None, ge=1),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return timeline_direction.report(db, owned_document(db, user.id, document_id), limit, revision)


@router.get("/documents/{document_id}/timeline/editorial")
def timeline_editorial(
    document_id: str, card_id: UUID4 | None = None,
    render_job_id: str | None = Query(default=None, min_length=1, max_length=120),
    guide_id: str | None = Query(default=None, min_length=1, max_length=90),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    try:
        record = owned_document(db, user.id, document_id)
        if guide_id:
            from ..services.studios.video_repertoire import SOL_EDITORIAL_CARDS, SOL_SOURCE, read_card

            cards = {f"sol/{key}": {**card, "source": SOL_SOURCE, "availability": "guide"}
                     for key, card in SOL_EDITORIAL_CARDS.items()}
            guide = read_card(cards, guide_id, 0)
            if guide.get("status") == "missing":
                raise HTTPException(404, detail={"code": "editorial_guide_not_found"})
            return guide
        return timeline_direction.editorial(db, record, card_id, render_job_id)
    except ValueError as error:
        if str(error) in {"editorial_scene_not_found", "timeline_review_render_unavailable"}:
            raise HTTPException(404, detail={"code": str(error)}) from error
        raise failure(error) from error


@router.post("/documents/{document_id}/timeline/simulate")
def simulate_timeline(
    document_id: str, request: TimelineSimulateRequest,
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    try:
        _, result = timeline_editor.simulate(db, owned_document(db, user.id, document_id), request)
        return result
    except ValueError as error:
        raise failure(error) from error


@router.get("/documents/{document_id}/timeline/transition-handles")
def inspect_transition_handles(
    document_id: str, revision: int = Query(ge=1),
    track_id: str = Query(min_length=1, max_length=120),
    left_item_id: str = Query(min_length=1, max_length=120),
    right_item_id: str = Query(min_length=1, max_length=120),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    try:
        return timeline_editor.transition_handles(
            db, owned_document(db, user.id, document_id), revision, track_id, left_item_id, right_item_id,
        )
    except ValueError as error:
        raise failure(error) from error


@router.get("/documents/{document_id}/timeline/comparisons")
def list_timeline_comparisons(document_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return timeline_direction.comparisons(db, owned_document(db, user.id, document_id))


@router.get("/documents/{document_id}/timeline/comparisons/{identifier}")
def get_timeline_comparison(
    document_id: str, identifier: str, db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    result = timeline_direction.comparisons(db, owned_document(db, user.id, document_id), identifier)
    if result is None:
        raise HTTPException(404, detail={"code": "timeline_comparison_not_found"})
    return result


@router.post("/documents/{document_id}/timeline/report")
def record_timeline_observation(
    document_id: str,
    request: TimelineObservationRequest,
    key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    try:
        return timeline_direction.record_observation(db, owned_document(db, user.id, document_id), request, key)
    except ValueError as error:
        db.rollback()
        raise failure(error) from error


def dispatch(job):
    from ..tasks import execute_studio_generation

    settings = get_settings()
    enqueue_job_task(execute_studio_generation, job, isolated_queues_enabled=settings.studio_isolated_queues_enabled)


@router.post("/documents/{document_id}/render-jobs", status_code=202)
def render_job(
    document_id: str,
    request: TimelineRenderRequest,
    key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return submit_render(db, user, document_id, request, key)


@router.post("/documents/{document_id}/assemblies", status_code=202)
def assemble_video(
    document_id: str,
    request: AssemblyRenderRequest,
    key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return submit_render(db, user, document_id, request, key)


@router.get("/assembly-capability")
def assembly_capability(_user: User = Depends(get_current_user)):
    try:
        assembly_ffmpeg.require_available()
    except ValueError:
        return {"available": False, "frameRate": assembly_ffmpeg.FPS}
    return {"available": True, "frameRate": assembly_ffmpeg.FPS}


def submit_render(db, user, document_id, request, key):
    try:
        job, created = timeline_editor.create_render(db, owned_document(db, user.id, document_id), request, user, key)
        if created:
            try:
                dispatch(job)
            except Exception:
                job.status, job.error_code, job.error_message = (
                    "failed",
                    "queue_unavailable",
                    "O processamento não está disponível. Tente novamente.",
                )
                db.commit()
        return job_out(job)
    except ValidationError as error:
        db.rollback()
        raise HTTPException(422, detail={"code": "invalid_video_assembly"}) from error
    except ValueError as error:
        db.rollback()
        raise failure(error) from error
