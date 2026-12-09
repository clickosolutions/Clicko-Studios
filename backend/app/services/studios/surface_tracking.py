"""Associate chroma tracking data and an immutable matte with a motion project."""

from pathlib import Path
from tempfile import TemporaryDirectory

from sqlalchemy import select, update

from ...models import CreativeDocument, VideoDirectionRevision
from ...providers.studios import surface_tracking
from ..object_storage import get_object_storage, sha256_file
from . import timeline_editor, video_direction
from .compatibility import record_to_contract
from .media_storage import scoped_asset, write_asset

OPERATION = "surface_track"


def prepare(db, record, request, key):
    contract = record_to_contract(record)
    timeline_editor.editable(contract)
    if contract.composition.narrative.get("editingMode") != "motion":
        raise ValueError("scene_surface_requires_motion_project")
    if request.source_asset_id not in video_direction.project_assets(db, record):
        raise ValueError("scene_surface_source_not_in_project")
    source = scoped_asset(db, record.workspace_id, request.source_asset_id)
    timeline_editor.verify_assembly_usage(db, contract, source)
    if not (source.media_type or "").startswith("video/"):
        raise ValueError("scene_surface_video_required")

    request_key = "surface:" + timeline_editor.digest(key)
    parameters = request.model_dump(mode="json", by_alias=True)
    fingerprint = timeline_editor.digest({
        "request": parameters,
        "sourceChecksum": source.checksum_sha256,
    })

    def replay():
        row = db.scalar(select(VideoDirectionRevision).where(
            VideoDirectionRevision.document_id == record.id,
            VideoDirectionRevision.request_key == request_key,
        ))
        if row:
            if row.input_snapshot["digest"] != fingerprint:
                raise ValueError("scene_surface_idempotency_conflict")
            scoped_asset(db, record.workspace_id, row.result["matteAssetId"], row.result["matteChecksumSha256"])
            return dict(row.result)
        return None

    if previous := replay():
        return previous
    if contract.revision != request.expected_revision:
        raise ValueError("studio_document_conflict")
    if not surface_tracking.available():
        raise ValueError("scene_surface_runtime_unavailable")
    page = contract.composition.pages[0]
    with TemporaryDirectory(prefix="clicko-surface-") as name, get_object_storage(source.storage_backend).materialize(source.storage_key) as path:
        if sha256_file(path) != source.checksum_sha256:
            raise ValueError("scene_surface_source_changed")
        matte, corners, dimensions = surface_tracking.prepare(path, Path(name), request, page.width, page.height)
        db.execute(update(CreativeDocument).where(CreativeDocument.id == record.id)
                   .values(revision=CreativeDocument.revision))
        db.refresh(record)
        if previous := replay():
            db.commit()
            return previous
        if record.revision != request.expected_revision:
            raise ValueError("studio_document_conflict")
        current_source = scoped_asset(db, record.workspace_id, source.id, source.checksum_sha256)
        timeline_editor.verify_assembly_usage(db, record_to_contract(record), current_source)
        provenance = {"sourceAssetId": source.id, "sourceChecksumSha256": source.checksum_sha256,
                      "sourceStartFrame": request.start_frame, "durationFrames": request.duration_frames}
        storage = storage_key = None
        try:
            artifact, storage, storage_key = write_asset(
                db, record, matte, suffix=".mp4", media_type="video/mp4", asset_type="video",
                source_name="clicko-surface-track", title="Matte · " + source.title,
                metadata={"surfaceTrack": provenance, "role": "matte"},
            )
            result = {
                **provenance, "frameRate": 30, "documentRevision": record.revision,
                "analysisWidth": dimensions[0], "analysisHeight": dimensions[1],
                "surfaceKeys": corners, "matteAssetId": artifact.id, "matteChecksumSha256": artifact.checksum_sha256,
                "media": [{"assetId": artifact.id, "role": "matte"}],
            }
            db.add(VideoDirectionRevision(document_id=record.id, document_revision=record.revision,
                    operation=OPERATION, request_key=request_key, status="succeeded",
                    input_snapshot={"digest": fingerprint, "request": parameters}, result=result))
            db.commit()
            return result
        except Exception:
            db.rollback()
            if storage and storage_key:
                storage.delete(storage_key)
            raise
