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
    MediaTimelineV1,
    ReviewReferenceV1,
)
from ...domain.studios.timeline_editor import (
    JOB_TYPE, PROVIDER, MotionKey, TimelineEditRequest, TimelinePreview, TimelineSimulateRequest, VisualMotion,
)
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

UNCHANGED = object()
SEQUENCE_KEY = "professionalSequences"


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
    if timeline.transitions:
        from ...domain.studios.timeline_transitions import validate_transitions

        validate_transitions(timeline)
    fps = timeline.frame_rate.numerator / timeline.frame_rate.denominator
    if not 1 <= fps <= 60 or timeline.duration_frames / fps > 600:
        raise ValueError("timeline_duration_or_rate_exceeds_limit")
    if not (320 <= page.width <= 1920 and 320 <= page.height <= 1920 and page.width % 2 == page.height % 2 == 0):
        raise ValueError("timeline_dimensions_unsupported")
    motion = contract.composition.narrative.get("editingMode") == "motion"
    if len(timeline.tracks) > (64 if motion else 16):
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
                if item.composition_revision_id:
                    if track.kind not in {"video", "overlay"} or contract.composition.narrative.get("editingMode") != "motion":
                        raise ValueError("timeline_composition_requires_motion_video")
                else:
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
    if motion:
        from .professional_edits import validate_render_complexity

        validate_render_complexity(timeline, len(page.layers))
    elif len(ids) > 32:
        raise ValueError("timeline_layer_limit")
    if require_content and not ids:
        raise ValueError("timeline_empty")
    return asset_ids


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def timeline_events(db, record):
    return select(StudioDomainEvent).where(
        StudioDomainEvent.workspace_id == record.workspace_id,
        StudioDomainEvent.aggregate_id == record.id,
        StudioDomainEvent.event_type == "studio.video.timeline.saved",
    )


def replay_edit(db, record, key, fingerprint):
    event = db.scalar(timeline_events(db, record).where(StudioDomainEvent.payload["key"].as_string() == key))
    if not event:
        return None
    if event.payload["digest"] != fingerprint:
        raise ValueError("idempotency_payload_conflict")
    return CreativeDocumentV1.model_validate(event.payload["document"])


def patched_timeline(timeline, changes):
    from .scene_sound import rebase_timeline_markers
    from .timeline_ai import patch_timeline
    from .timeline_markers import align_items

    if timeline is None:
        raise ValueError("timeline_required")
    updated = MediaTimelineV1.model_validate(patch_timeline(
        timeline.model_dump(mode="json", by_alias=True),
        [change.model_dump(mode="json", by_alias=True) for change in changes],
    ))
    return align_items(rebase_timeline_markers(timeline, updated))[0]


def restored_document(db, record, revision):
    event = db.scalar(timeline_events(db, record).where(StudioDomainEvent.payload["revision"].as_integer() == revision))
    if event:
        return CreativeDocumentV1.model_validate(event.payload["document"])
    for snapshot in reversed(record.versions or []):
        document = snapshot.get("canonicalDocument")
        if document and document.get("revision") == revision:
            return CreativeDocumentV1.model_validate(document)
    raise ValueError("timeline_revision_unavailable")


def restored_timeline(db, record, revision):
    return restored_document(db, record, revision).composition.media_timeline


def with_timeline(contract, timeline):
    return contract.model_copy(update={
        "composition": contract.composition.model_copy(update={"media_timeline": timeline}),
    })


def expanded_snapshot(contract):
    data = contract.composition.narrative.get(SEQUENCE_KEY)
    if not data:
        return contract
    from ...domain.studios.professional_editing import ProfessionalSequences
    from .professional_edits import expand_sequences

    return with_timeline(contract, expand_sequences(
        contract.composition.media_timeline, ProfessionalSequences.model_validate(data),
    ))


def source_limits(db, record, contract, operations):
    timeline = contract.composition.media_timeline
    ids = set()
    referenced_items = set()
    for operation in operations:
        for field in ("item_id", "left_item_id", "right_item_id"):
            if identifier := getattr(operation, field, None):
                referenced_items.add(identifier)
        if identifier := getattr(operation, "asset_id", None):
            ids.add(identifier)
        clip = getattr(operation, "clip", None)
        if clip and getattr(clip, "asset_id", None):
            ids.add(clip.asset_id)
    for track in timeline.tracks:
        for item in getattr(track, "clips", []):
            if item.id in referenced_items:
                ids.add(item.asset_id)
    return probe_source_limits(db, record, contract, ids)


def probe_source_limits(db, record, contract, ids, *, transition=False):
    from ...domain.studios.timeline_transitions import video_duration
    from .video_direction import project_assets

    from . import timeline_compositions

    scene_ids = {identifier for identifier in ids if timeline_compositions.is_composition(identifier)}
    limits = {}
    if scene_ids:
        scenes = timeline_compositions.resolve(db, record, contract)
        if transition and any(scenes[key].scene.transparent for key in scene_ids if key in scenes):
            raise ValueError("timeline_transition_alpha_source_unsupported")
        limits = timeline_compositions.source_limits(scenes)
        if not scene_ids <= limits.keys():
            raise ValueError("timeline_composition_revision_not_found")
        limits = {identifier: limits[identifier] for identifier in scene_ids}
    ids = ids - scene_ids
    project = project_assets(db, record)
    if not ids <= project.keys():
        raise ValueError("timeline_asset_not_in_project")
    checksums = {asset.id: asset.checksum for asset in contract.assets}
    for identifier in ids:
        asset = scoped_asset(db, record.workspace_id, identifier, checksums.get(identifier))
        verify_assembly_usage(db, contract, asset)
        if (asset.media_type or "").startswith("image/"):
            if transition:
                raise ValueError("timeline_transition_requires_video_source")
            limits[identifier] = None
            continue
        with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as path:
            if sha256_file(path) != asset.checksum_sha256:
                raise ValueError("timeline_material_changed")
            info = renderer.probe(path)
            if transition:
                limits[identifier] = video_duration(info)
                continue
            duration = info["format"].get("duration")
            if duration is None:
                raise ValueError("timeline_source_duration_unavailable")
            limits[identifier] = round(float(duration) * 1_000_000)
    return limits


def transition_handles(db, record, revision, track_id, left_id, right_id):
    from ...domain.studios.timeline_transitions import coverage, join

    contract = record_to_contract(record)
    if contract.revision != revision:
        raise ValueError("studio_document_conflict")
    editable(contract)
    timeline = contract.composition.media_timeline
    if timeline is None:
        raise ValueError("timeline_required")
    joined = join(timeline, track_id, left_id, right_id)
    ids = {joined.left.asset_id, joined.right.asset_id}
    limits = probe_source_limits(db, record, contract, ids, transition=True)
    return {"revision": revision, "trackId": track_id, **coverage(timeline, joined, limits)}


def check_transition_sources(db, record, contract):
    from ...domain.studios.timeline_transitions import active_transitions, check_coverage

    timeline = contract.composition.media_timeline
    if timeline is None or not timeline.transitions:
        return
    joins = list(active_transitions(timeline, 0, timeline.duration_frames))
    ids = {item.asset_id for _, joined in joins for item in (joined.left, joined.right)}
    limits = probe_source_limits(db, record, contract, ids, transition=True)
    for transition, joined in joins:
        check_coverage(timeline, joined, transition, limits)


def simulate(db, record, request):
    from .professional_edits import apply_operations
    from .scene_sound import resolved_timeline_events
    from .timeline_markers import align_items

    contract = record_to_contract(record)
    if contract.revision != request.expected_revision:
        raise ValueError("studio_document_conflict")
    editable(contract)
    if not contract.composition.media_timeline:
        raise ValueError("timeline_required")
    timeline, summary = apply_operations(
        contract.composition.media_timeline, request.operations,
        source_limits=source_limits(db, record, contract, request.operations),
    )
    timeline, warnings = align_items(timeline)
    snapshot = expanded_snapshot(with_timeline(contract, timeline))
    validate(snapshot)
    check_transition_sources(db, record, snapshot)
    return timeline, {
        "expectedRevision": contract.revision,
        "timeline": timeline.model_dump(mode="json", by_alias=True),
        "effects": summary, "events": resolved_timeline_events(timeline), "warnings": warnings,
    }


def preview_snapshot(snapshot, preview, candidate=None):
    from .timeline_markers import align_items

    timeline = snapshot.composition.media_timeline
    if timeline is None:
        if preview:
            raise ValueError("timeline_required")
        return snapshot
    if candidate is not None:
        timeline = MediaTimelineV1.model_validate(candidate)
    elif preview and preview.operations:
        raise ValueError("timeline_preview_operations_not_admitted")
    elif preview and preview.changes:
        timeline = patched_timeline(timeline, preview.changes)
    else:
        timeline, _ = align_items(timeline)
    ratio = timeline.frame_rate
    if preview and (preview.end_frame > timeline.duration_frames
                    or (preview.end_frame - preview.start_frame) * ratio.denominator > 10 * ratio.numerator):
        raise ValueError("timeline_preview_invalid_range")
    return with_timeline(snapshot, timeline)


def with_preview_assets(snapshot, records):
    if not records:
        return snapshot
    return snapshot.model_copy(update={
        "assets": [*snapshot.assets, *(AssetReferenceV1.model_validate(entry) for entry in records)],
    })


def apply_edit(db, record, request, user, key):
    if request.timeline is not None:
        return save(db, record, TimelineEditRequest(
            expected_revision=request.expected_revision, timeline=request.timeline,
        ), user, key)
    fingerprint = digest(request.model_dump(mode="json", by_alias=True, exclude_none=True))
    previous = replay_edit(db, record, key, fingerprint)
    if previous:
        return previous
    current = record_to_contract(record)
    if current.revision != request.expected_revision:
        previous = replay_edit(db, record, key, fingerprint)
        if previous:
            return previous
        raise ValueError("studio_document_conflict")
    timeline = current.composition.media_timeline
    sequences = UNCHANGED
    if request.changes:
        timeline = patched_timeline(timeline, request.changes)
    elif request.operations:
        timeline, _ = simulate(db, record, request)
    elif request.sequences is not None:
        from ...domain.studios.professional_editing import ProfessionalSequences
        from .professional_edits import validate_sequence_update

        old = current.composition.narrative.get(SEQUENCE_KEY)
        if old:
            validate_sequence_update(ProfessionalSequences.model_validate(old), request.sequences)
        sequences = request.sequences.model_dump(mode="json", by_alias=True)
    elif request.restore_revision:
        restored = restored_document(db, record, request.restore_revision)
        timeline = restored.composition.media_timeline
        sequences = restored.composition.narrative.get(SEQUENCE_KEY)
    else:
        job = db.get(StudioGenerationJob, request.preview_job_id)
        if (not job or job.workspace_id != record.workspace_id or job.document_id != record.id
                or job.job_type != JOB_TYPE or job.provider != PROVIDER or job.status != "succeeded"
                or not job.request_payload.get("timelinePreview")):
            raise ValueError("timeline_preview_not_ready")
        if job.request_payload["documentRevision"] != request.expected_revision:
            raise ValueError("studio_document_conflict")
        for entry in job.request_payload.get("timelineCandidateAssets", []):
            asset = scoped_asset(db, current.workspace_id, entry["id"], entry["checksum"])
            verify_assembly_usage(db, current, asset)
            try:
                with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as path:
                    if sha256_file(path) != entry["checksum"]:
                        raise ValueError("timeline_candidate_material_changed")
            except OSError as error:
                raise ValueError("timeline_candidate_material_unavailable") from error
        base = CreativeDocumentV1.model_validate(job.request_payload["documentSnapshot"])
        preview = TimelinePreview.model_validate(job.request_payload["timelinePreview"])
        result = job.result_payload or {}
        if result.get("warnings") and any(
            warning.get("code") in {"timeline_item_anchor_unresolved", "timeline_mix_outdated"}
            for warning in result["warnings"] if isinstance(warning, dict)
        ):
            raise ValueError("timeline_preview_has_unresolved_warnings")
        timeline = preview_snapshot(base, preview, job.request_payload.get("timelineCandidate")).composition.media_timeline
    if timeline is None:
        raise ValueError("timeline_required")
    return save(db, record, TimelineEditRequest(
        expected_revision=request.expected_revision, timeline=timeline,
    ), user, key, fingerprint=fingerprint, rebase_markers=False, sequences=sequences)


def save(db, record, request, user, key, *, operation=None, extra_asset_ids=(),
         fingerprint=None, rebase_markers=True, sequences=UNCHANGED):
    from .scene_sound import rebase_timeline_markers
    from .timeline_markers import align_items

    fingerprint = fingerprint or digest(request.model_dump(mode="json", by_alias=True))
    if extra_asset_ids:
        fingerprint = digest({"request": fingerprint, "importAssetIds": sorted(set(extra_asset_ids))})
    previous = replay_edit(db, record, key, fingerprint)
    if previous:
        return previous
    db.refresh(record)
    if record.revision != request.expected_revision:
        previous = replay_edit(db, record, key, fingerprint)
        if previous:
            return previous
        raise ValueError("studio_document_conflict")
    current = record_to_contract(record)
    timeline = (
        rebase_timeline_markers(current.composition.media_timeline, request.timeline)
        if rebase_markers else request.timeline
    )
    timeline, _ = align_items(timeline)
    frame_rate = timeline.frame_rate.numerator / timeline.frame_rate.denominator
    pages = [
        current.composition.pages[0].model_copy(
            update={"duration_ms": round(timeline.duration_frames / frame_rate * 1000)}
        ),
        *current.composition.pages[1:],
    ]
    narrative = dict(current.composition.narrative)
    if sequences is not UNCHANGED:
        if sequences is None:
            narrative.pop(SEQUENCE_KEY, None)
        else:
            narrative[SEQUENCE_KEY] = sequences
    composition = current.composition.model_copy(update={
        "media_timeline": timeline, "pages": pages, "narrative": narrative,
    })
    contract = current.model_copy(update={"composition": composition})
    expanded = expanded_snapshot(contract)
    from . import timeline_compositions

    references = validate(expanded) | set(extra_asset_ids)
    references.update(timeline_compositions.asset_checksums(timeline_compositions.resolve(db, record, expanded)))
    check_transition_sources(db, record, expanded)
    if manifest := narrative.get(SEQUENCE_KEY):
        from ...domain.studios.professional_editing import ProfessionalSequences
        from .professional_edits import sequence_asset_ids

        definitions = ProfessionalSequences.model_validate(manifest)
        references |= sequence_asset_ids(definitions)
        for definition in definitions.sequences:
            sequence = with_timeline(contract, definition.timeline)
            references |= validate(sequence)
            references.update(timeline_compositions.asset_checksums(timeline_compositions.resolve(db, record, sequence)))
        references = {identifier for identifier in references if not timeline_compositions.is_composition(identifier)}
    assets = {a.id: a for a in current.assets}
    if composition.narrative.get("editingMode") == "motion":
        from .video_direction import project_assets

        if not references <= project_assets(db, record).keys():
            raise ValueError("timeline_asset_not_in_project")
    total = 0
    for identifier in references:
        asset = scoped_asset(db, record.workspace_id, identifier)
        verify_assembly_usage(db, contract, asset)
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
        previous = replay_edit(db, record, key, fingerprint)
        if previous:
            return previous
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
    request.request.pop("timelineCandidate", None)
    request.request.pop("timelineCandidateAssets", None)
    request.request.pop("previewSound", None)
    preview_data = request.request.get("timelinePreview")
    preview = TimelinePreview.model_validate(preview_data) if preview_data else None
    if preview and preview.operations:
        _, result = simulate(db, record, TimelineSimulateRequest(
            expected_revision=snapshot.revision, operations=preview.operations,
        ))
        request.request["timelineCandidate"] = result["timeline"]
    snapshot = expanded_snapshot(preview_snapshot(snapshot, preview, request.request.get("timelineCandidate")))
    from . import timeline_compositions

    references = validate(snapshot, require_content=True)
    scene_sources = timeline_compositions.resolve(db, record, snapshot)
    references.update(timeline_compositions.asset_checksums(scene_sources))
    if not (preview and preview.operations):
        check_transition_sources(db, record, snapshot)
    known = {asset.id: asset.checksum for asset in snapshot.assets}
    missing = references - {key for key, checksum in known.items() if checksum}
    authorized = {}
    if preview and missing and not missing.intersection(known):
        from .video_direction import project_assets

        authorized = project_assets(db, record)
    imports = []
    for identifier in sorted(references):
        checksum = known.get(identifier)
        if not checksum:
            if identifier not in authorized:
                raise ValueError("timeline_snapshot_asset_checksum_required")
            asset = scoped_asset(db, snapshot.workspace_id, identifier)
            imports.append(AssetReferenceV1(
                id=asset.id, media_type=asset.media_type, checksum=asset.checksum_sha256, origin="workspace",
            ).model_dump(mode="json", by_alias=True))
        else:
            asset = scoped_asset(db, snapshot.workspace_id, identifier, checksum)
        verify_assembly_usage(db, snapshot, asset)
        if (asset.object_metadata or {}).get("timelinePreview"):
            raise ValueError("timeline_preview_is_not_source_material")
    if imports:
        request.request["timelineCandidateAssets"] = imports
        snapshot = with_preview_assets(snapshot, imports)
    if preview and preview.sound_scene_id:
        from . import preview_sound

        request.request["previewSound"] = preview_sound.plan(db, record, snapshot, preview)
    render = renderer.capability()
    if not render["available"]:
        raise ValueError("timeline_runtime_unavailable")
    if scene_sources and not render.get("losslessComposition"):
        raise ValueError("timeline_composition_runtime_unavailable")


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
        for entry in (metadata.get("sceneProgram") or {}).get("sources", []):
            pending.append(scoped_asset(db, contract.workspace_id, entry["assetId"], entry["checksumSha256"]))
        if provenance := metadata.get("surfaceTrack"):
            pending.append(scoped_asset(db, contract.workspace_id, provenance["sourceAssetId"],
                                        provenance["sourceChecksumSha256"]))
        for identifier, checksum in (metadata.get("sceneExchange") or {}).get("sources", {}).items():
            pending.append(scoped_asset(db, contract.workspace_id, identifier, checksum))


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
    preview = getattr(request, "preview", None)
    preview_data = preview.model_dump(mode="json", by_alias=True, exclude_none=True) if preview else None
    provider = assembly_ffmpeg.PROVIDER if assembly else PROVIDER
    if preview and preview.comparison_id:
        # The pair and side identify the operation across different client sessions.
        key = "comparison:" + digest([record.id, preview.comparison_id, preview.side])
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
            or previous.request_payload.get("timelinePreview") != preview_data
            or (VideoAssembly.model_validate(previous.request_payload["assembly"]) if previous.request_payload.get("assembly") else None) != assembly
        ):
            raise ValueError("idempotency_payload_conflict")
        return previous, False
    contract = record_to_contract(record)
    if contract.revision != request.expected_revision:
        raise ValueError("studio_document_conflict")
    if preview and preview.comparison_id:
        from .timeline_direction import comparison_jobs

        db.refresh(record, with_for_update=True)
        if record.revision != request.expected_revision:
            raise ValueError("studio_document_conflict")
        for side in comparison_jobs(db, record, preview.comparison_id):
            other = side.request_payload["timelinePreview"]
            if (side.request_payload["documentRevision"] != request.expected_revision
                    or any(other.get(field) != preview_data.get(field)
                           for field in ("startFrame", "endFrame", "soundSceneId", "soundTrackRoles", "quality"))):
                raise ValueError("timeline_comparison_basis_conflict")
    payload = {
        "documentSnapshot": contract.model_dump(by_alias=True, mode="json"),
        "documentRevision": contract.revision,
    }
    if assembly:
        payload["assembly"] = plan
    if preview:
        payload["timelinePreview"] = preview_data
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


def preview_range(preview):
    return {"startFrame": preview.start_frame, "endFrame": preview.end_frame}


def preview_fingerprint(contract, preview, checksums, sound=None, compositions=None):
    page = contract.composition.pages[0].model_dump(mode="json", by_alias=True)
    if not page["layers"]:
        page.pop("durationMs", None)
    return digest({
        "format": "timeline-preview.v6",
        "quality": preview.quality,
        "timeline": renderer.preview_signature(contract.composition.media_timeline, preview, checksums, compositions),
        "page": page,
        "editingMode": contract.composition.narrative.get("editingMode"),
        "range": preview_range(preview),
        "assets": checksums,
        "renderer": renderer.capability(),
        "sound": sound,
    })


def reused_preview(db, job, contract, preview, fingerprint, warnings, is_cancelled):
    previous = db.scalar(select(StudioGenerationJob).where(
        StudioGenerationJob.workspace_id == job.workspace_id,
        StudioGenerationJob.document_id == job.document_id,
        StudioGenerationJob.job_type == JOB_TYPE,
        StudioGenerationJob.provider == PROVIDER,
        StudioGenerationJob.id != job.id,
        StudioGenerationJob.status == "succeeded",
        StudioGenerationJob.result_payload["previewFingerprint"].as_string() == fingerprint,
    ).order_by(StudioGenerationJob.created_at.desc()).limit(1))
    if not previous or not previous.result_payload or not previous.result_payload.get("assetId"):
        return None
    try:
        asset = scoped_asset(db, job.workspace_id, previous.result_payload["assetId"],
                             previous.result_payload["checksumSha256"])
        if (asset.object_metadata or {}).get("timelinePreview") != preview_range(preview):
            return None
        with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as source:
            if sha256_file(source) != asset.checksum_sha256:
                return None
    except (KeyError, ValueError, FileNotFoundError):
        return None
    if is_cancelled():
        raise InterruptedError("timeline_cancelled")
    return {
        **previous.result_payload,
        "documentRevision": contract.revision,
        "jobId": job.id,
        "warnings": warnings,
        "cacheHit": True,
        "reusedFromJobId": previous.id,
    }


def mix_warnings(timeline, asset_id, mix, visual_fingerprint):
    warnings = []
    if mix.get("timelineFingerprint") != visual_fingerprint:
        warnings.append({"code": "timeline_mix_outdated", "assetId": asset_id})
    basis = (mix.get("window") or {}).get("startFrame", 0)
    fps = timeline.frame_rate.numerator / timeline.frame_rate.denominator
    for track in timeline.tracks:
        if track.kind != "audio" or track.muted:
            continue
        for item in track.clips:
            if not item.enabled or item.asset_id != asset_id:
                continue
            source = item.source.start_microseconds if item.source else 0
            if (abs(item.timeline.start_frame - basis - source * fps / 1_000_000) > fps / 1_000_000
                    or item.playback_rate != 1):
                warnings.append({"code": "timeline_mix_offset_changed", "assetId": asset_id, "itemId": item.id})
    return warnings


def execute(db, job, progress, is_cancelled):
    contract = CreativeDocumentV1.model_validate(job.request_payload["documentSnapshot"])
    if contract.workspace_id != job.workspace_id or contract.document_id != job.document_id:
        raise ValueError("timeline_job_identity_mismatch")
    assembly = (
        VideoAssembly.model_validate(job.request_payload["assembly"])
        if job.provider == assembly_ffmpeg.PROVIDER
        else None
    )
    preview_data = job.request_payload.get("timelinePreview")
    preview = TimelinePreview.model_validate(preview_data) if preview_data else None
    if not assembly:
        contract = with_preview_assets(contract, job.request_payload.get("timelineCandidateAssets"))
        contract = expanded_snapshot(preview_snapshot(contract, preview, job.request_payload.get("timelineCandidate")))
    references = assembly.asset_ids if assembly else validate(contract, require_content=True)
    record = db.get(CreativeDocument, job.document_id)
    if not record or record.workspace_id != job.workspace_id:
        raise ValueError("timeline_document_unavailable")
    # Recover delivery after a worker interruption between asset commit and job acknowledgement.
    cached = cached_render_asset(db, job.workspace_id, job.id)
    if cached and not preview:
        with get_object_storage(cached.storage_backend).materialize(cached.storage_key) as path:
            if sha256_file(path) != cached.checksum_sha256:
                raise ValueError("timeline_cached_output_checksum_mismatch")
        return cached.object_metadata["result"]
    written = []
    warnings = []
    fingerprint = None
    stem = None
    try:
        with ExitStack() as stack:
            if assembly:
                directory, paths = stack.enter_context(assembly_files(db, record, job, assembly))
                output, metadata = assembly_ffmpeg.render(
                    assembly, paths, directory, progress, is_cancelled,
                    brand_accent=job.request_payload.get("captionAccent"), check_quality=True,
                )
            else:
                from . import preview_sound, timeline_compositions
                from .scene_sound import timeline_fingerprint
                from .timeline_markers import align_items

                checksums = {a.id: a.checksum for a in contract.assets}
                total = 0
                timeline = contract.composition.media_timeline
                _, warnings = align_items(timeline)
                visual_fingerprint = timeline_fingerprint(timeline)
                material = {}
                sound = job.request_payload.get("previewSound")
                sound_paths = preview_sound.verified_sources(stack, db, contract, sound) if sound else {}
                source_specs = timeline_compositions.resolve(db, record, contract)
                page = contract.composition.pages[0]
                width, height = page.width, page.height
                if preview and preview.quality == "draft":
                    width, height = renderer.preview_dimensions(width, height)
                plans = timeline_compositions.windows(
                    timeline, source_specs, preview.start_frame if preview else 0,
                    preview.end_frame if preview else timeline.duration_frames, width, height,
                )
                proofs = [
                    {"assetId": plan.asset_id, "itemIds": list(plan.item_ids),
                     "startFrame": plan.first, "endFrame": plan.last, "fingerprint": plan.fingerprint,
                     "layers": [layer["id"] for layer in plan.spec["layers"]]}
                    for plan in plans
                ]
                if preview:
                    references = renderer.preview_references(contract, preview)
                    references.difference_update(source_specs)
                references.update(asset for plan in plans for asset in plan.assets)
                for identifier in references:
                    asset = scoped_asset(db, contract.workspace_id, identifier, checksums.get(identifier))
                    verify_assembly_usage(db, contract, asset)
                    details = asset.object_metadata or {}
                    if details.get("timelinePreview"):
                        raise ValueError("timeline_preview_is_not_source_material")
                    mix = details.get("timelineMix", {})
                    if mix and not sound:
                        warnings.extend(mix_warnings(timeline, identifier, mix, visual_fingerprint))
                    total += asset.size_bytes or 0
                    if total > 1024**3:
                        raise ValueError("timeline_media_size_limit")
                    material[identifier] = asset
                directory, params, _manifest = stack.enter_context(
                    workspace_files(db, record, None, extra_asset_ids=references)
                )
                if any(entry["checksumSha256"] != checksums.get(entry["assetId"]) for entry in params["media"]):
                    raise ValueError("timeline_material_changed")
                if preview:
                    fingerprint = preview_fingerprint(
                        contract, preview, {identifier: checksums[identifier] for identifier in references}, sound,
                        {item_id: plan.fingerprint for plan in plans for item_id in plan.item_ids},
                    )
                    if cached:
                        with get_object_storage(cached.storage_backend).materialize(cached.storage_key) as path:
                            if sha256_file(path) != cached.checksum_sha256:
                                raise ValueError("timeline_cached_output_checksum_mismatch")
                        if is_cancelled():
                            raise InterruptedError("timeline_cancelled")
                        return {**cached.object_metadata["result"], "warnings": warnings, **({"compositionWindows": proofs} if proofs else {})}
                    reused = reused_preview(db, job, contract, preview, fingerprint, warnings, is_cancelled)
                    if reused:
                        return {**reused, **({"compositionWindows": proofs} if proofs else {})}
                paths = {entry["assetId"]: entry["path"] for entry in params["media"]}
                media_info = {}
                for identifier, asset in material.items():
                    if not (asset.media_type or "").startswith("image/"):
                        media_info[identifier] = renderer.probe(paths[identifier])
                        if any(
                            s.get("width", 0) * s.get("height", 0) > 3840 * 2160 for s in media_info[identifier]["streams"]
                        ):
                            raise ValueError("timeline_source_resolution_limit")
                composition_inputs = {}
                for index, plan in enumerate(plans):
                    rendered = timeline_compositions.materialize(
                        plan, directory / f"composition-{index}.nut", paths, width, height, is_cancelled,
                    )
                    for item_id in plan.item_ids:
                        composition_inputs[item_id] = (rendered, plan.first)
                    duration = source_specs[plan.asset_id].scene.duration_frames
                    media_info[plan.asset_id] = {
                        "format": {"duration": str(duration / timeline_compositions.FPS)},
                        "streams": [{"codec_type": "video", "width": width, "height": height,
                                     "duration_ts": duration, "time_base": "1/30",
                                     "pix_fmt": "bgra" if plan.spec.get("transparent") else "bgr0"}],
                    }
                fps = timeline.frame_rate.numerator / timeline.frame_rate.denominator
                for mask in (t for t in timeline.tracks if t.kind == "mask"):
                    if mask.artifact_asset_id not in paths:
                        continue
                    target = next(t for t in timeline.tracks if t.id == mask.target_track_id)
                    mask_info = media_info.get(mask.artifact_asset_id)
                    if mask_info:
                        if not any(s["codec_type"] == "video" for s in mask_info["streams"]):
                            raise ValueError("timeline_mask_visual_required")
                        # Moving mattes use the same source time/rate as each target clip.
                        for clip in target.clips:
                            if preview and not renderer.overlaps(clip.timeline, preview.start_frame, preview.end_frame):
                                continue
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
                        if clip.asset_id not in paths and clip.id not in composition_inputs:
                            continue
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
                render_options = {"preview": preview} if preview else {}
                if plans:
                    render_options["composition_inputs"] = composition_inputs
                if sound:
                    rendered_audio, stem = preview_sound.render(sound, sound_paths, directory, is_cancelled)
                    render_options["preview_audio"] = rendered_audio
                    render_options["preview_mute_tracks"] = sound.get("tracks", [])
                    embedded_inputs = sound.get("embeddedInputs")
                    if embedded_inputs is None:
                        embedded_inputs = [
                            layer["assetId"] for layer in sound["request"]["layers"] if layer.get("useOriginalAudio")
                        ]
                    render_options["preview_mute_assets"] = set(embedded_inputs) | {
                        identifier for identifier, asset in material.items()
                        if (asset.object_metadata or {}).get("timelineMix")
                    }
                output, metadata = renderer.render(contract, paths, directory, media_info, is_cancelled, **render_options)
                if plans:
                    metadata["compositionWindows"] = proofs
                if sound:
                    metadata["soundEvents"] = sound["events"]
                    metadata["waveform"] = preview_sound.waveform(output, preview, timeline)
                    metadata["soundChecksums"] = sound["checksums"]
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
                source_name=(
                    job.provider if assembly or preview or contract.composition.narrative.get("editingMode") == "motion"
                    else "clicko-craft"
                ),
                title=f"{contract.title} · {'prévia' if preview else 'revisão'} {contract.revision}",
                metadata={
                    "timelineJobId": job.id,
                    "documentRevision": contract.revision,
                    **({"timelinePreview": preview_range(preview)} if preview else {}),
                },
            )
            written.append((storage, storage_key))
            db.flush()
            voice_result = {}
            if stem and stem.is_file():
                voice, store, key = write_asset(
                    db, record, stem, suffix=".wav", media_type="audio/wav", asset_type="audio",
                    source_name=PROVIDER, title=f"{contract.title} · diálogo da prévia",
                    metadata={"timelinePreview": preview_range(preview), "documentRevision": contract.revision},
                )
                written.append((store, key))
                db.flush()
                voice_result = {"voiceAssetId": voice.id, "voiceChecksumSha256": voice.checksum_sha256}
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
                "warnings": warnings,
                **({"preview": preview_range(preview), "previewFingerprint": fingerprint, "cacheHit": False}
                   if preview else {}),
                **metadata,
                **voice_result,
            }
            asset.object_metadata = {**asset.object_metadata, "result": result, "provider": job.provider}
            asset.tags = [*asset.tags, "clicko-video-preview" if preview else "clicko-video-export"]
            if is_cancelled():
                db.rollback()
                for store, key in written:
                    store.delete(key)
                return {"cancelled": True}
            if preview:
                db.commit()
                return result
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
            for store, key in written:
                store.delete(key)
        return {"cancelled": True}
    except Exception:
        if written:
            db.rollback()
            for store, key in written:
                store.delete(key)
        raise
