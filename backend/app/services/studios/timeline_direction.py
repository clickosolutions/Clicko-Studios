"""Scoped motion project inventory and evidence from the editing workflow."""

from datetime import UTC
from math import ceil
from statistics import median

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from ...domain.studios.contracts import CreativeDocumentV1
from ...domain.studios.timeline_editor import JOB_TYPE, PROVIDER, TimelinePreview
from ...models import StudioDomainEvent, StudioGenerationJob, VideoDirectionRevision
from ...providers.studios import direction_scene, surface_tracking, timeline_ffmpeg
from . import scene_sound, timeline_editor, timeline_editorial, video_direction
from .compatibility import record_to_contract
from .media_storage import scoped_asset
from .video_repertoire import VISUAL_DIRECTION
from .timeline_markers import align_items

REVIEW = "timeline_review"


def capabilities(db):
    from .jobs import require_speech_provider_admission
    from .speech_runtime import load_speech_runtime_configuration

    voices = []
    try:
        speech = load_speech_runtime_configuration()
    except ValueError:
        speech = None
    for runtime in speech.runtimes if speech else []:
        if runtime.job_type != "stock_voice":
            continue
        try:
            require_speech_provider_admission(db, job_type="stock_voice", provider_name=runtime.provider)
        except ValueError:
            continue
        voices.append(runtime.provider)
    scene_runtime = direction_scene.runtime_inventory()
    render = timeline_ffmpeg.capability()
    return {
        **render,
        "sceneProgram": scene_runtime,
        "visualDirection": VISUAL_DIRECTION,
        "previewMaxSeconds": 10,
        "timelineTransitions": {"kinds": ["dissolve", "dip_to_black", "reveal"], "preservesDuration": True,
                                "audioIndependent": True, "maxFramesPerSide": 90, "revealShapes": ["linear", "radial"]},
        "layeredScene": {"available": bool(render.get("losslessComposition")),
                         "standaloneRenderAvailable": bool(scene_runtime and scene_runtime["available"]),
                         "clockFps": 30, "maxLayers": 32, "maxSourceImages": 4,
                         "timelineReference": "compositionRevisionId", "previewProfiles": ["draft", "detail"],
                         "layers": ["image", "rect", "ellipse", "ring", "text", "light", "group", "path"],
                         "transparentOverlay": True, "layerMatte": True, "bezier": True, "surfaceKeys": True,
                         "chromaTrackingAvailable": surface_tracking.available()},
        "editingModeDefault": "motion",
        "speech": {"available": bool(voices), "providers": voices},
    }


def renders(db, record, limit, revision=None):
    statement = select(StudioGenerationJob).where(
        StudioGenerationJob.workspace_id == record.workspace_id,
        StudioGenerationJob.document_id == record.id,
        StudioGenerationJob.job_type == JOB_TYPE,
    )
    if revision is not None:
        statement = statement.where(StudioGenerationJob.request_payload["documentRevision"].as_integer() == revision)
    return db.scalars(statement.order_by(StudioGenerationJob.created_at.desc()).limit(limit)).all()


def inventory(db, record, contract):
    assets = video_direction.project_assets(db, record)
    bound = {item.id: item for item in contract.assets}
    for job in renders(db, record, 100):
        asset_id = (job.result_payload or {}).get("assetId")
        if not asset_id or asset_id in assets or not job.request_payload.get("timelinePreview"):
            continue
        try:
            assets[asset_id] = scoped_asset(db, record.workspace_id, asset_id)
        except ValueError:
            continue
    items = []
    timeline = contract.composition.media_timeline
    fingerprint = scene_sound.timeline_fingerprint(timeline) if timeline else None
    for asset in assets.values():
        meta = asset.object_metadata or {}
        mix = meta.get("timelineMix")
        resource = meta.get("editingResource", {})
        rights = bound[asset.id].rights_status if asset.id in bound else "unknown"
        items.append({
            "assetId": asset.id,
            "title": asset.title,
            "mediaType": asset.media_type,
            "checksum": asset.checksum_sha256,
            "rightsStatus": meta.get("rightsStatus", rights),
            "conditionOfUse": resource.get("usage") or resource.get("licenseStatus"),
            "origin": "preview" if meta.get("timelinePreview") else "direction" if meta.get("directionRevisionId")
            else meta.get("provider") or "project",
            "revisionId": meta.get("directionRevisionId"),
            "documentRevision": meta.get("documentRevision"),
            "sceneProgram": meta.get("sceneProgram"),
            "timelineMix": mix,
            "mixOutdated": bool(mix and mix.get("timelineFingerprint") != fingerprint),
        })
    return sorted(items, key=lambda item: (item["title"] or "", item["assetId"]))


def revisions(db, record):
    rows = db.execute(timeline_editor.timeline_events(db, record).with_only_columns(
        StudioDomainEvent.payload["revision"].as_integer(),
        StudioDomainEvent.occurred_at,
    ).order_by(StudioDomainEvent.occurred_at.desc()).limit(50))
    return [{"revision": revision, "savedAt": saved_at} for revision, saved_at in rows]


def inspect(db, record):
    from .scene_production import project_art_review

    contract = record_to_contract(record)
    timeline_editor.editable(contract)
    timeline = contract.composition.media_timeline
    expanded = timeline_editor.expanded_snapshot(contract).composition.media_timeline if timeline else None
    narrative = contract.composition.narrative
    return {
        "documentId": record.id,
        "revision": contract.revision,
        "mode": narrative.get("editingMode", "montagem"),
        "timeline": timeline.model_dump(mode="json", by_alias=True) if timeline else None,
        "events": scene_sound.resolved_timeline_events(expanded),
        "eventWarnings": align_items(expanded)[1] if expanded else [],
        "materials": inventory(db, record, contract),
        "revisions": revisions(db, record),
        "capabilities": capabilities(db),
        "sceneCards": narrative.get("sceneCards", {}),
        "artReview": project_art_review(db, record, contract),
        "sequences": narrative.get(timeline_editor.SEQUENCE_KEY),
    }


def comparison_jobs(db, record, identifier=None):
    statement = select(StudioGenerationJob).where(
        StudioGenerationJob.workspace_id == record.workspace_id,
        StudioGenerationJob.document_id == record.id,
        StudioGenerationJob.job_type == JOB_TYPE,
        StudioGenerationJob.provider == PROVIDER,
    )
    key = StudioGenerationJob.request_payload["timelinePreview"]["comparisonId"].as_string()
    statement = statement.where(key == identifier if identifier else key.is_not(None))
    return db.scalars(statement.order_by(StudioGenerationJob.created_at.desc()).limit(100)).all()


def review_basis(db, record, render_job_id, revision=None):
    job = db.get(StudioGenerationJob, render_job_id)
    if (not job or job.document_id != record.id or job.workspace_id != record.workspace_id
            or job.status != "succeeded" or job.job_type != JOB_TYPE or job.provider != PROVIDER
            or job.request_payload.get("assembly")
            or revision is not None and job.request_payload.get("documentRevision") != revision):
        raise ValueError("timeline_review_render_unavailable")
    base = CreativeDocumentV1.model_validate(job.request_payload["documentSnapshot"])
    base = timeline_editor.with_preview_assets(base, job.request_payload.get("timelineCandidateAssets"))
    candidate = job.request_payload.get("timelinePreview")
    preview = TimelinePreview.model_validate(candidate) if candidate else None
    chosen = timeline_editor.preview_snapshot(base, preview, job.request_payload.get("timelineCandidate"))
    return timeline_editor.expanded_snapshot(chosen), preview


def editorial(db, record, card_id=None, render_job_id=None):
    current = record_to_contract(record)
    timeline_editor.editable(current)
    if render_job_id:
        contract, preview = review_basis(db, record, render_job_id)
    else:
        contract, preview = timeline_editor.expanded_snapshot(current), None
    result = timeline_editorial.editorial_view(contract, video_direction.project_assets(db, record), card_id)
    motion = {}
    if render_job_id:
        render = db.get(StudioGenerationJob, render_job_id).result_payload or {}
        motion = {key: render[key] for key in ("motionReview", "compositionWindows") if key in render}
        windows = render.get("compositionWindows", [])
        for scene in result["scenes"]:
            anchor = scene.get("motionAnchor")
            if not anchor:
                continue
            covered = [
                entry for reference in anchor["compositions"] for entry in windows
                if entry["assetId"] == f"composition:{reference['compositionRevisionId']}"
                and ("itemIds" not in entry or reference["itemId"] in entry["itemIds"])
            ]
            if covered:
                anchor["renderCoverage"] = "layer_in_window" if any(
                    anchor["layerId"] in entry.get("layers", []) for entry in covered
                ) else "layer_outside_window"
    return {
        **result, **motion, "documentId": record.id, "renderJobId": render_job_id,
        "window": {"startFrame": preview.start_frame, "endFrame": preview.end_frame} if preview else None,
        "reviewProcedure": [
            "Confira a consequência com imagem e sem narração. Diga o que ela comprova e onde termina a evidência.",
            "Compare duas ordens ou duas durações com os mesmos materiais. Mude um elemento por vez.",
            "Ouça a voz seca em volume comparável. Confira a palavra de apoio, o recuo da trilha e o ruído de ambiente.",
            "Faça a primeira pergunta sem entregar o tema: o que você esperava, o que mudou e em que imagem percebeu?",
            "Reveja a abertura junto do final. Confirme o que o motivo ganha depois da demonstração.",
        ],
    }


def comparisons(db, record, identifier=None):
    groups = {}
    for job in comparison_jobs(db, record, identifier):
        preview = job.request_payload["timelinePreview"]
        key = preview["comparisonId"]
        basis = job.request_payload["documentSnapshot"]["composition"]["mediaTimeline"]
        group = groups.setdefault(key, {
            "comparisonId": key, "expectedRevision": job.request_payload["documentRevision"],
            "startFrame": preview["startFrame"], "endFrame": preview["endFrame"],
            "frameRate": basis["frameRate"], "sides": {},
        })
        group["sides"].setdefault(preview["side"], {
            "jobId": job.id, "status": job.status, "result": job.result_payload,
            "errorCode": job.error_code,
            **({"soundChoice": preview["soundChoice"]} if preview.get("soundChoice") else {}),
        })
    return groups.get(identifier) if identifier else {"items": list(groups.values())}


def elapsed(start, end):
    if start is None or end is None:
        return None
    return round(max(0, (as_utc(end) - as_utc(start)).total_seconds()), 3)


def as_utc(value):
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def timing_summary(values):
    values = sorted(value for value in values if value is not None)
    return {
        "samples": len(values),
        "medianSeconds": round(median(values), 3) if values else None,
        "p95Seconds": values[ceil(len(values) * 0.95) - 1] if len(values) >= 20 else None,
    }


def review_receipt(row):
    return {"reviewId": row.id, "recordedAt": as_utc(row.created_at),
            **{key: value for key, value in row.input_snapshot.items() if key != "syncMeasurements"},
            **(row.result or {})}


def summarize_observations(observations):
    windows = {}
    for review in observations:
        interval = (review["revision"], review["startFrame"], review["endFrame"], review.get("renderJobId"))
        # Reports are newest first. One viewer counts once per visual version and interval.
        windows.setdefault(interval, {}).setdefault(review["reviewer"], review)
    result = []
    for (revision, start, end, job), viewers in windows.items():
        scored = [review for review in viewers.values()
                  if "understood" in review and "recognizedProof" in review]
        result.append({
            "revision": revision, "startFrame": start, "endFrame": end, "renderJobId": job,
            "reviewers": len(viewers), "scoredReviewers": len(scored),
            "understoodAndRecognizedProof": sum(
                review["understood"] and review["recognizedProof"] for review in scored
            ),
        })
    return result


def summarize_first_viewings(observations):
    cases = {}
    for entry in observations:
        first = entry.get("firstViewing")
        if not first or first["source"] != "viewer" or first["audienceFamiliarity"] != "unfamiliar":
            continue
        key = (entry["revision"], entry.get("renderJobId"), first["cardId"], entry["startFrame"], entry["endFrame"])
        cases.setdefault(key, {}).setdefault(entry["reviewer"], entry)
    return [
        {
            "revision": revision, "renderJobId": job, "cardId": card, "startFrame": start, "endFrame": end,
            "unfamiliarViewers": len(viewers),
            "recognizedProof": sum(entry.get("recognizedProof") is True for entry in viewers.values()),
            "discoveryTimingAvailable": sum(entry.get("beforeAnswer") is not None for entry in viewers.values()),
            "understoodBeforeAnswer": sum(
                entry.get("beforeAnswer") is True and entry.get("understood") is True
                and entry.get("recognizedProof") is True for entry in viewers.values()
            ),
        }
        for (revision, job, card, start, end), viewers in cases.items()
    ]


def report(db, record, limit, revision=None):
    technical = []
    for job in renders(db, record, limit, revision):
        outcome = job.result_payload or {}
        preview = job.request_payload.get("timelinePreview")
        technical.append({
            "jobId": job.id,
            "revision": job.request_payload.get("documentRevision"),
            "operation": "preview" if preview else "assembly" if job.request_payload.get("assembly") else "export",
            "interval": {k: preview[k] for k in ("startFrame", "endFrame")} if preview else None,
            "changedItems": len(preview.get("changes", [])) if preview else None,
            "status": job.status,
            "errorCode": job.error_code,
            "assetId": outcome.get("assetId"),
            "queueSeconds": elapsed(job.created_at, job.started_at),
            "processingSeconds": outcome.get("processingSeconds", elapsed(job.started_at, job.finished_at)),
            "cacheHit": outcome.get("cacheHit", False),
            "warnings": outcome.get("warnings", []),
        })
    direction_rows = select(VideoDirectionRevision).where(VideoDirectionRevision.document_id == record.id)
    if revision is not None:
        direction_rows = direction_rows.where(VideoDirectionRevision.document_revision == revision)
    rows = db.scalars(direction_rows.order_by(VideoDirectionRevision.created_at.desc()).limit(limit)).all()
    observations = [review_receipt(row) for row in rows if row.operation == REVIEW]
    measurements = []
    for row in rows:
        if row.operation != REVIEW:
            continue
        for entry in row.input_snapshot.get("syncMeasurements", []):
            difference = entry["observedFrame"] - entry["expectedFrame"]
            measurements.append({
                **entry, "reviewId": row.id, "revision": row.document_revision,
                "renderJobId": row.input_snapshot.get("renderJobId"),
                "deltaFrames": difference, "withinOneFrame": abs(difference) <= 1,
            })
    direction = []
    for row in rows:
        if row.operation not in {"scene", "mix", "extract_audio"}:
            continue
        outcome = row.result or {}
        sound = row.input_snapshot.get("sceneSound") or {}
        direction.append({
            "revisionId": row.id,
            "revision": row.document_revision,
            "operation": row.operation,
            "status": row.status,
            "processingSeconds": outcome["processingMs"] / 1000 if "processingMs" in outcome else None,
            "cacheHit": bool(outcome.get("reusedFromRevisionId")),
            "sceneProgram": outcome.get("sceneProgram"),
            "audioInspection": outcome.get("audioInspection"),
            "timelineMix": outcome.get("timelineMix"),
            "mixReview": outcome.get("mixReview"),
            "events": sound.get("events", []),
        })
    successful_previews = [
        item for item in technical if item["operation"] == "preview" and item["status"] == "succeeded"
    ]
    return {
        "documentId": record.id,
        "revision": record.revision,
        "selectedRevision": revision,
        "technical": technical,
        "syncMeasurements": measurements,
        "direction": direction,
        "previewQueue": timing_summary([item["queueSeconds"] for item in successful_previews]),
        "previewProcessing": timing_summary([item["processingSeconds"] for item in successful_previews]),
        "programWindowsRendered": sum(item["operation"] == "scene" and item["status"] == "succeeded"
                                      and not item["cacheHit"] for item in direction),
        "programWindowsReused": sum(item["operation"] == "scene" and item["cacheHit"] for item in direction),
        "editorialStatus": "recorded" if observations else "pending",
        "editorialResults": summarize_observations(observations),
        "firstViewingResults": summarize_first_viewings(observations),
        "observations": observations,
    }


def record_observation(db, record, data, key):
    snapshot = data.model_dump(mode="json", by_alias=True, exclude_none=True)
    request_key = "motion-observation:" + timeline_editor.digest(key)
    statement = select(VideoDirectionRevision).where(
        VideoDirectionRevision.document_id == record.id,
        VideoDirectionRevision.request_key == request_key,
    )
    row = db.scalar(statement)
    if not row:
        current = record_to_contract(record)
        timeline_editor.editable(current)
        if data.render_job_id:
            contract, preview = review_basis(db, record, data.render_job_id, data.revision)
        else:
            chosen = (current if data.revision == current.revision
                      else timeline_editor.restored_document(db, record, data.revision))
            contract, preview = timeline_editor.expanded_snapshot(chosen), None
        timeline = contract.composition.media_timeline
        if timeline is None:
            raise ValueError("timeline_required")
        start, end = (preview.start_frame, preview.end_frame) if preview else (0, timeline.duration_frames)
        if not start <= data.start_frame < data.end_frame <= end:
            raise ValueError("timeline_review_invalid_range")
        outcome = {}
        if first := data.first_viewing:
            discovery = first.discovery_frame
            if discovery is not None and not data.start_frame <= discovery < data.end_frame:
                raise ValueError("timeline_review_discovery_outside_range")
            view = timeline_editorial.editorial_view(contract, video_direction.project_assets(db, record), first.card_id)
            scene = view["scenes"][0]
            answer = scene["answerFrame"]
            windows = scene["proofWindows"]
            if windows and not any(data.start_frame < window["endFrame"] and window["startFrame"] < data.end_frame
                                   for window in windows):
                raise ValueError("timeline_review_scene_outside_range")
            outcome = {"answerFrame": answer, "beforeAnswer": (
                discovery < answer if discovery is not None and answer is not None
                and data.start_frame <= answer < data.end_frame else None
            )}
        if data.sync_measurements:
            events = scene_sound.resolved_timeline_events(timeline)
            for measurement in data.sync_measurements:
                event = events.get(measurement.marker_id)
                if (not event or event["issue"]
                        or not data.start_frame <= measurement.expected_frame < data.end_frame
                        or not data.start_frame <= measurement.observed_frame < data.end_frame):
                    raise ValueError("timeline_measurement_invalid")
        row = VideoDirectionRevision(document_id=record.id, document_revision=data.revision,
                                     request_key=request_key, operation=REVIEW, status="succeeded",
                                     input_snapshot=snapshot, result=outcome)
        db.add(row)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            row = db.scalar(statement)
            if not row:
                raise
    if row.input_snapshot != snapshot:
        raise ValueError("idempotency_payload_conflict")
    return review_receipt(row)
