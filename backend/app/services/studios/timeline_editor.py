"""Canonical video editing, immutable render requests and durable delivery."""

from __future__ import annotations

import json
from contextlib import ExitStack, contextmanager
from datetime import UTC, datetime
from hashlib import sha256
from tempfile import TemporaryDirectory

from sqlalchemy import literal_column, select, update

from ...domain.studios.contracts import (
    AssetReferenceV1,
    CreateGenerationJobRequest,
    CreativeDocumentV1,
    ExportReferenceV1,
    ReviewReferenceV1,
)
from ...domain.studios.timeline_editor import JOB_TYPE, PROVIDER, MotionKey, VisualMotion
from ...domain.studios.video_assembly import VideoAssembly
from ...models import BrandProfile, CreativeDocument, LibraryAsset, StudioDomainEvent, StudioGenerationJob
from ...providers.studios.assembly_finishing import safe_accent
from ...providers.studios import timeline_ffmpeg as renderer
from ...providers.studios import assembly_ffmpeg
from ..object_storage import get_object_storage, sha256_file
from .compatibility import composition_to_canvas, persist_contract, record_to_contract
from .media_storage import scoped_asset, workspace_files, write_asset
from .kernel import emit_event
from .review_binding import invalidate_linked_post_review
from .scene_reference_intake import ensure_project_usage


def editable(contract):
    if contract.content_type != "video" or contract.native_editor_state:
        raise ValueError("timeline_requires_canonical_video_project")
    if len(contract.composition.pages) != 1:
        raise ValueError("timeline_existing_composition_requires_native_editor")
    if contract.composition.pages[0].layers:
        from ...domain.studios.local_composition import validate_composition

        validate_composition(contract.composition, contract.content_type)


def validate(contract, *, require_content=False):
    editable(contract)
    page, timeline = contract.composition.pages[0], contract.composition.media_timeline
    if not timeline:
        raise ValueError("timeline_required")
    fps = timeline.frame_rate.numerator / timeline.frame_rate.denominator
    if not 1 <= fps <= 60 or timeline.duration_frames / fps > 600:
        raise ValueError("timeline_duration_or_rate_exceeds_limit")
    if not (320 <= page.width <= 1920 and 320 <= page.height <= 1920 and page.width % 2 == page.height % 2 == 0):
        raise ValueError("timeline_dimensions_unsupported")
    if len(timeline.tracks) > 16:
        raise ValueError("timeline_track_limit")
    from ...domain.studios.local_composition import validate_composition

    ids = {layer.id for layer in page.layers}
    asset_ids = validate_composition(contract.composition, contract.content_type) if page.layers else set()
    masked = set()
    for track in timeline.tracks:
        if track.kind == "mask":
            target = next((t for t in timeline.tracks if t.id == track.target_track_id), None)
            if not target or target.kind not in {"video", "overlay"} or target.id in masked:
                raise ValueError("timeline_mask_target_invalid")
            masked.add(target.id)
            asset_ids.add(track.artifact_asset_id)
            continue
        if track.kind not in {"video", "audio", "overlay", "caption", "marker"}:
            raise ValueError("timeline_track_unsupported")
        items = track.cues if track.kind == "caption" else getattr(track, "clips", [])
        for item in items:
            if item.id in ids:
                raise ValueError("timeline_item_ids_must_be_unique")
            ids.add(item.id)
            if item.timeline.start_frame + item.timeline.duration_frames > timeline.duration_frames:
                raise ValueError("timeline_item_exceeds_duration")
            if track.kind == "caption":
                if item.style.font_asset_id or item.style.preset or item.style.emphasis_color:
                    raise ValueError("timeline_caption_style_unsupported")
                motion = VisualMotion.model_validate(item.motion)
            else:
                if item.effects:
                    raise ValueError("timeline_effect_not_supported")
                if getattr(item, "pan", 0) != 0:
                    raise ValueError("timeline_audio_pan_not_supported")
                motion = VisualMotion.model_validate(item.transform)
                if motion.background_color:
                    raise ValueError("timeline_background_requires_title")
                asset_ids.add(item.asset_id)
            keys = [MotionKey.model_validate(k) for k in item.keyframes]
            if len(keys) > 32 or len({(k.property, k.frame) for k in keys}) != len(keys):
                raise ValueError("timeline_keyframes_invalid")
            if any(k.frame > item.timeline.duration_frames for k in keys):
                raise ValueError("timeline_keyframe_exceeds_clip")
            if any(k.property in {"cropX", "cropY"} for k in keys) and motion.crop is None:
                raise ValueError("timeline_crop_motion_requires_window")
            if motion.fade_in_frames + motion.fade_out_frames > item.timeline.duration_frames:
                raise ValueError("timeline_fade_exceeds_clip")
            if track.kind == "audio" and (
                item.fade_in_frames + item.fade_out_frames > item.timeline.duration_frames or keys or item.transform
            ):
                raise ValueError("timeline_audio_parameters_unsupported")
    if len(ids) > 32:
        raise ValueError("timeline_layer_limit")
    if require_content and not ids:
        raise ValueError("timeline_empty")
    return asset_ids


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def save(db, record, request, user, key, *, operation=None, extra_asset_ids=()):
    fingerprint = digest(request.model_dump(mode="json", by_alias=True))
    if extra_asset_ids:
        fingerprint = digest({"request": fingerprint, "importAssetIds": sorted(set(extra_asset_ids))})
    events = db.scalars(
        select(StudioDomainEvent).where(
            StudioDomainEvent.aggregate_id == record.id, StudioDomainEvent.event_type == "studio.video.timeline.saved"
        )
    ).all()
    for event in events:
        if event.payload.get("key") == key:
            if event.payload["digest"] != fingerprint:
                raise ValueError("idempotency_payload_conflict")
            # Return the exact committed revision; never claim old edits saved newer ones.
            return CreativeDocumentV1.model_validate(event.payload["document"])
    db.refresh(record)
    if record.revision != request.expected_revision:
        raise ValueError("studio_document_conflict")
    current = record_to_contract(record)
    frame_rate = request.timeline.frame_rate.numerator / request.timeline.frame_rate.denominator
    pages = [
        current.composition.pages[0].model_copy(
            update={"duration_ms": round(request.timeline.duration_frames / frame_rate * 1000)}
        ),
        *current.composition.pages[1:],
    ]
    composition = current.composition.model_copy(update={"media_timeline": request.timeline, "pages": pages})
    contract = current.model_copy(update={"composition": composition})
    references = validate(contract) | set(extra_asset_ids)
    assets = {a.id: a for a in current.assets}
    total = 0
    for identifier in references:
        asset = scoped_asset(db, record.workspace_id, identifier)
        if not (asset.media_type or "").startswith(("video/", "audio/", "image/")):
            raise ValueError("timeline_media_type_unsupported")
        if (
            (asset.object_metadata or {}).get("rightsStatus") == "restricted"
            or assets.get(identifier)
            and assets[identifier].rights_status == "restricted"
        ):
            raise ValueError("timeline_asset_restricted")
        total += asset.size_bytes or 0
        assets[identifier] = AssetReferenceV1(
            id=asset.id,
            media_type=asset.media_type,
            checksum=asset.checksum_sha256,
            origin="workspace",
            rights_status=assets[identifier].rights_status if identifier in assets else "unknown",
        )
    if total > 1024**3:
        raise ValueError("timeline_media_size_limit")
    if len(assets) > 1000:
        raise ValueError("timeline_asset_reference_limit")
    now = datetime.now(UTC)
    contract = contract.model_copy(
        update={
            "assets": list(assets.values()),
            "revision": current.revision + 1,
            "actor_id": user.id,
            "updated_at": now,
            "status": "draft",
            "review": ReviewReferenceV1(),
        }
    )
    payload = contract.model_dump(mode="json", by_alias=True)
    snapshots = [
        *(record.versions or []),
        {
            "number": record.version,
            "label": "Edição de vídeo",
            "createdAt": now.isoformat(),
            "actorId": user.id,
            "canonicalDocument": current.model_dump(mode="json", by_alias=True),
            "document": record.document,
        },
    ][-20:]
    changed = db.execute(
        update(CreativeDocument)
        .where(CreativeDocument.id == record.id, CreativeDocument.revision == request.expected_revision)
        .values(
            canonical_document=payload,
            document=composition_to_canvas(contract).model_dump(by_alias=True),
            revision=contract.revision,
            versions=snapshots,
            updated_at=now,
        ),
        execution_options={"synchronize_session": False},
    )
    if changed.rowcount != 1:
        db.rollback()
        raise ValueError("studio_document_conflict")
    invalidate_linked_post_review(db, record)
    emit_event(
        db,
        workspace_id=record.workspace_id,
        event_type="studio.video.timeline.saved",
        aggregate_type="creative_document",
        aggregate_id=record.id,
        actor_id=user.id,
        correlation_id=key,
        payload={"key": key, "digest": fingerprint, "revision": contract.revision, "document": payload},
    )
    if operation:
        from uuid import uuid4

        answer = {"document": payload, "receiptId": str(uuid4()), "aiTrace": operation.get("aiTrace", {})}
        emit_event(
            db,
            workspace_id=record.workspace_id,
            event_type="studio.craft.operation_committed",
            aggregate_type="creative_document",
            aggregate_id=record.id,
            actor_id=user.id,
            correlation_id=key,
            payload={**operation, "receipt": answer},
        )
    db.commit()
    db.refresh(record)
    return contract


def assembly_accent(db, workspace_id):
    return safe_accent(db.scalar(select(BrandProfile.primary_color).where(BrandProfile.workspace_id == workspace_id)))


def validate_admission(db, request, *, capture_assembly_checksums=False):
    snapshot = CreativeDocumentV1.model_validate(request.request.get("documentSnapshot"))
    record = db.get(CreativeDocument, request.document_id)
    if (
        request.provider not in {PROVIDER, assembly_ffmpeg.PROVIDER}
        or not record
        or request.workspace_id != record.workspace_id
        or snapshot != record_to_contract(record)
    ):
        raise ValueError("timeline_render_snapshot_conflict")
    if request.provider == assembly_ffmpeg.PROVIDER:
        plan = VideoAssembly.model_validate(request.request.get("assembly"))
        if snapshot.content_type != "video" or snapshot.native_editor_state:
            raise ValueError("moneyprinterturbo_requires_new_video_project")
        checksums = assembly_checksums(db, snapshot, plan)
        if capture_assembly_checksums:
            request.request["assemblyChecksums"] = checksums
        elif checksums != request.request.get("assemblyChecksums"):
            raise ValueError("moneyprinterturbo_material_changed")
        if plan.captions and "captionAccent" not in request.request:
            request.request["captionAccent"] = assembly_accent(db, record.workspace_id)
        assembly_ffmpeg.require_available()
        return
    validate(snapshot, require_content=True)
    known = {asset.id: asset.checksum for asset in snapshot.assets}
    for identifier in validate(snapshot):
        if not known.get(identifier):
            raise ValueError("timeline_snapshot_asset_checksum_required")
        scoped_asset(db, snapshot.workspace_id, identifier, known[identifier])
    if not renderer.capability()["available"]:
        raise ValueError("timeline_runtime_unavailable")


def verify_assembly_usage(db, contract, asset, *, commercial_audio=False):
    refs = {item.id: item for item in contract.assets}
    pending = [asset]
    visited = set()
    while pending:
        current = pending.pop()
        if current.id in visited:
            continue
        visited.add(current.id)
        ensure_project_usage(contract, current)
        ref = refs.get(current.id)
        metadata = current.object_metadata or {}
        if (ref and ref.rights_status == "restricted") or metadata.get("rightsStatus") == "restricted":
            raise ValueError("scene_reference_permission_required")
        sources = metadata.get("audioSourceIds", [])
        if commercial_audio and not sources and (not ref or ref.rights_status != "verified"):
            raise ValueError("direction_audio_rights_unverified")
        for identifier in sources:
            pending.append(scoped_asset(db, contract.workspace_id, identifier))


def assembly_checksums(db, contract, plan):
    checksums = {}
    total = 0
    for identifier in plan.asset_ids:
        asset = scoped_asset(db, contract.workspace_id, identifier)
        verify_assembly_usage(db, contract, asset, commercial_audio=plan.commercial_audio and identifier == plan.audio_asset_id)
        media_type = asset.media_type or ""
        if identifier == plan.caption_font_asset_id:
            permitted = media_type == "font/woff2"
        else:
            permitted = media_type.startswith("audio/" if identifier == plan.audio_asset_id else "video/")
        if not permitted:
            raise ValueError("moneyprinterturbo_material_type_mismatch")
        if not asset.checksum_sha256 or not asset.storage_key:
            raise ValueError("moneyprinterturbo_material_not_stored")
        checksums[identifier] = asset.checksum_sha256
        total += asset.size_bytes or 0
    if total > 1024**3:
        raise ValueError("timeline_media_size_limit")
    return checksums


def create_render(db, record, request, user, key):
    from .jobs import create_job

    assembly = getattr(request, "assembly", None)
    plan = assembly.model_dump(mode="json", by_alias=True) if assembly else None
    provider = assembly_ffmpeg.PROVIDER if assembly else PROVIDER
    # Replaying an admitted request remains safe after the project changes.
    previous = db.scalar(
        select(StudioGenerationJob).where(
            StudioGenerationJob.workspace_id == record.workspace_id,
            StudioGenerationJob.job_type == JOB_TYPE,
            StudioGenerationJob.idempotency_key == key,
        )
    )
    if previous:
        if (
            previous.document_id != record.id
            or previous.request_payload.get("documentRevision") != request.expected_revision
            or previous.provider != provider
            or (VideoAssembly.model_validate(previous.request_payload["assembly"]) if previous.request_payload.get("assembly") else None) != assembly
        ):
            raise ValueError("idempotency_payload_conflict")
        return previous, False
    contract = record_to_contract(record)
    if contract.revision != request.expected_revision:
        raise ValueError("studio_document_conflict")
    payload = {
        "documentSnapshot": contract.model_dump(by_alias=True, mode="json"),
        "documentRevision": contract.revision,
    }
    if assembly:
        payload["assembly"] = plan
    return create_job(
        db,
        CreateGenerationJobRequest(
            workspace_id=record.workspace_id,
            document_id=record.id,
            job_type=JOB_TYPE,
            provider=provider,
            correlation_id=key,
            request=payload,
        ),
        key,
        user,
        capture_assembly_checksums=assembly is not None,
    )


@contextmanager
def assembly_files(db, record, job, assembly):
    with TemporaryDirectory(prefix="clicko-assembly-") as directory, ExitStack() as stack:
        paths = {}
        checksums = job.request_payload["assemblyChecksums"]
        contract = record_to_contract(record)
        for identifier in assembly.asset_ids:
            asset = scoped_asset(db, record.workspace_id, identifier, checksums[identifier])
            verify_assembly_usage(db, contract, asset,
                                  commercial_audio=assembly.commercial_audio and identifier == assembly.audio_asset_id)
            storage = get_object_storage(asset.storage_backend)
            path = stack.enter_context(storage.materialize(asset.storage_key))
            if sha256_file(path) != checksums[identifier]:
                raise ValueError("moneyprinterturbo_material_changed")
            paths[identifier] = path
        yield directory, paths


def cached_render_asset(db, workspace_id, job_id):
    # Literal paths match the database expression index and are never user input.
    path = (
        "library_assets.metadata ->> 'timelineJobId'"
        if db.get_bind().dialect.name == "postgresql"
        else "json_extract(library_assets.metadata, '$.timelineJobId')"
    )
    return db.scalar(select(LibraryAsset).where(
        LibraryAsset.workspace_id == workspace_id,
        LibraryAsset.asset_type == "video",
        literal_column(path) == job_id,
    ).limit(1))


def execute(db, job, progress, is_cancelled):
    contract = CreativeDocumentV1.model_validate(job.request_payload["documentSnapshot"])
    if contract.workspace_id != job.workspace_id or contract.document_id != job.document_id:
        raise ValueError("timeline_job_identity_mismatch")
    assembly = (
        VideoAssembly.model_validate(job.request_payload["assembly"])
        if job.provider == assembly_ffmpeg.PROVIDER
        else None
    )
    references = assembly.asset_ids if assembly else validate(contract, require_content=True)
    record = db.get(CreativeDocument, job.document_id)
    if not record or record.workspace_id != job.workspace_id:
        raise ValueError("timeline_document_unavailable")
    # Recover delivery after a worker interruption between asset commit and job acknowledgement.
    cached = cached_render_asset(db, job.workspace_id, job.id)
    if cached:
        with get_object_storage(cached.storage_backend).materialize(cached.storage_key) as path:
            if sha256_file(path) != cached.checksum_sha256:
                raise ValueError("timeline_cached_output_checksum_mismatch")
        return cached.object_metadata["result"]
    written = None
    try:
        with ExitStack() as stack:
            if assembly:
                directory, paths = stack.enter_context(assembly_files(db, record, job, assembly))
                output, metadata = assembly_ffmpeg.render(
                    assembly, paths, directory, progress, is_cancelled,
                    brand_accent=job.request_payload.get("captionAccent"), check_quality=True,
                )
            else:
                checksums = {a.id: a.checksum for a in contract.assets}
                total = 0
                for identifier in references:
                    asset = scoped_asset(db, contract.workspace_id, identifier, checksums.get(identifier))
                    total += asset.size_bytes or 0
                    if total > 1024**3:
                        raise ValueError("timeline_media_size_limit")
                directory, params, _manifest = stack.enter_context(
                    workspace_files(db, record, None, extra_asset_ids=references)
                )
                paths = {entry["assetId"]: entry["path"] for entry in params["media"]}
                media_info = {}
                checksums = {a.id: a.checksum for a in contract.assets}
                total = 0
                for identifier in references:
                    asset = scoped_asset(db, contract.workspace_id, identifier, checksums.get(identifier))
                    total += asset.size_bytes or 0
                    if total > 1024**3:
                        raise ValueError("timeline_media_size_limit")
                    if not (asset.media_type or "").startswith("image/"):
                        media_info[identifier] = renderer.probe(paths[identifier])
                        if any(
                            s.get("width", 0) * s.get("height", 0) > 3840 * 2160 for s in media_info[identifier]["streams"]
                        ):
                            raise ValueError("timeline_source_resolution_limit")
                timeline = contract.composition.media_timeline
                fps = timeline.frame_rate.numerator / timeline.frame_rate.denominator
                for mask in (t for t in timeline.tracks if t.kind == "mask"):
                    target = next(t for t in timeline.tracks if t.id == mask.target_track_id)
                    mask_info = media_info.get(mask.artifact_asset_id)
                    if mask_info:
                        if not any(s["codec_type"] == "video" for s in mask_info["streams"]):
                            raise ValueError("timeline_mask_visual_required")
                        # Moving mattes use the same source time/rate as each target clip.
                        for clip in target.clips:
                            start = clip.source.start_microseconds / 1e6 if clip.source else 0
                            if start + clip.timeline.duration_frames / fps * clip.playback_rate > float(mask_info["format"]["duration"]) + 1 / fps:
                                raise ValueError("timeline_mask_source_range_exceeded")
                    elif mask.mode == "alpha":
                        from PIL import Image
                        with Image.open(paths[mask.artifact_asset_id]) as image:
                            if "A" not in image.getbands():
                                raise ValueError("timeline_mask_alpha_missing")
                for track in timeline.tracks:
                    for clip in getattr(track, "clips", []):
                        if clip.asset_id not in media_info:
                            if track.kind == "audio":
                                raise ValueError("timeline_audio_stream_missing")
                            continue
                        info = media_info[clip.asset_id]
                        required = clip.timeline.duration_frames / fps * clip.playback_rate
                        start = clip.source.start_microseconds / 1e6 if clip.source else 0
                        if clip.source and required > clip.source.duration_microseconds / 1e6 + 1 / fps:
                            raise ValueError("timeline_source_range_exceeded")
                        if start + required > float(info["format"]["duration"]) + 1 / fps:
                            raise ValueError("timeline_source_range_exceeded")
                        if not any(
                            s["codec_type"] == ("audio" if track.kind == "audio" else "video") for s in info["streams"]
                        ):
                            raise ValueError("timeline_media_stream_missing")
                progress(10)
                output, metadata = renderer.render(contract, paths, directory, media_info, is_cancelled)
            progress(90)
            if is_cancelled():
                return {"cancelled": True}
            asset, storage, storage_key = write_asset(
                db,
                record,
                output,
                suffix=".mp4",
                media_type="video/mp4",
                asset_type="video",
                source_name=assembly_ffmpeg.PROVIDER if assembly else "clicko-craft",
                title=f"{contract.title} · revisão {contract.revision}",
                metadata={"timelineJobId": job.id, "documentRevision": contract.revision},
            )
            written = storage, storage_key
            db.flush()
            result = {
                "schemaVersion": "studio.timeline-render-result.v1",
                "assetId": asset.id,
                "jobId": job.id,
                "documentId": contract.document_id,
                "workspaceId": contract.workspace_id,
                "documentRevision": contract.revision,
                "checksumSha256": asset.checksum_sha256,
                "mediaType": "video/mp4",
                "sizeBytes": asset.size_bytes,
                "downloadUrl": f"/api/v1/assets/{asset.id}/content",
                **metadata,
            }
            asset.object_metadata = {**asset.object_metadata, "result": result, "provider": job.provider}
            asset.tags = [*asset.tags, "clicko-video-export"]
            if is_cancelled():
                db.rollback()
                storage.delete(storage_key)
                return {"cancelled": True}
            db.refresh(record, with_for_update=True)
            latest = record_to_contract(record)
            exports = [
                *latest.exports,
                ExportReferenceV1(
                    asset_id=asset.id,
                    document_version=contract.version,
                    target="download",
                    format="mp4",
                    created_at=datetime.now(UTC),
                ),
            ][-100:]
            persist_contract(record, latest.model_copy(update={"exports": exports}))
            db.commit()
            return result
    except InterruptedError:
        if written:
            db.rollback()
            written[0].delete(written[1])
        return {"cancelled": True}
    except Exception:
        if written:
            db.rollback()
            written[0].delete(written[1])
        raise
