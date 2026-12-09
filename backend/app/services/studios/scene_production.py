"""Use the scene card to recover creative decisions and their technical evidence."""

from fractions import Fraction
from subprocess import SubprocessError

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from ...domain.studios.scene_cards import SceneCards
from ...models import VideoDirectionRevision
from ...providers.studios import sequence_review
from ..object_storage import get_object_storage, sha256_file
from . import layered_scenes, scene_positions, scene_sound, timeline_direction, timeline_editor, timeline_editorial, video_direction
from .compatibility import record_to_contract
from .scene_materials import restricted_asset_ids, video_access


PAUSE_AUDIO = "scene_pause_audio"


def asset_status(asset_id, checksum, assets, restricted):
    asset = assets.get(asset_id)
    if not asset or video_access(asset, assets, restricted) != "linked":
        return "unavailable"
    return "available" if asset.checksum_sha256 == checksum else "changed"


def composition_row(db, record, source):
    row = db.get(VideoDirectionRevision, str(source.revision_id))
    operation = layered_scenes.OPERATION if source.kind == "layers" else "scene"
    if row and row.document_id == record.id and row.operation == operation:
        return row
    return None


def validate_art(db, record, contract, art, assets):
    restricted = restricted_asset_ids(contract)
    for option in art.options:
        if option.composition_source and not composition_row(db, record, option.composition_source):
            raise ValueError("scene_art_composition_unavailable")
        for frame in option.style_frames:
            if frame.asset_id is None:
                continue
            if asset_status(frame.asset_id, frame.checksum, assets, restricted) != "available":
                raise ValueError("scene_art_style_frame_unavailable")
            mime = assets[frame.asset_id].media_type or ""
            if not mime.startswith(("image/", "video/")) or (frame.at_ms is not None and not mime.startswith("video/")):
                raise ValueError("scene_art_style_frame_invalid_type")


def composition_view(db, record, source, assets, restricted):
    basis = source.model_dump(mode="json", by_alias=True)
    row = composition_row(db, record, source)
    if row is None:
        return {**basis, "status": "unavailable"}
    if row.status != "succeeded":
        return {**basis, "status": row.status}
    manifest = row.input_snapshot.get("sceneProgram")
    if source.kind == "layers":
        pins = row.input_snapshot.get("sourceChecksums", {})
        details = {"sceneId": row.input_snapshot["sceneId"],
                   "layerIds": [layer["id"] for layer in row.input_snapshot["composition"]["layers"]]}
    elif manifest:
        pins = {item["assetId"]: item["checksumSha256"] for item in manifest.get("sources", [])}
        details = {"runtime": manifest["runtime"], "startFrame": manifest["startFrame"],
                   "frames": manifest["frames"], "totalFrames": manifest["totalFrames"]}
    else:
        return {**basis, "status": "unavailable"}
    inputs = [{"assetId": key, "checksum": checksum, "status": asset_status(key, checksum, assets, restricted)}
              for key, checksum in pins.items()]
    status = "available" if all(item["status"] == "available" for item in inputs) else "source_changed_or_unavailable"
    return {**basis, **details, "status": status, "sourceAssets": inputs}


def art_view(db, record, art, assets, restricted):
    if art is None:
        return {"options": [], "selectedOptionId": None, "issues": ["art_direction_missing"]}
    result = art.model_dump(mode="json", by_alias=True)
    issues = []
    if len(art.options) < 2:
        issues.append("art_alternative_missing")
    if art.selected_option_id is None:
        issues.append("art_selection_missing")
    elif not art.choice_reason.strip():
        issues.append("art_choice_reason_missing")
    for entry, option in zip(result["options"], art.options):
        entry["styleFrames"] = [
            {**value, "status": asset_status(frame.asset_id, frame.checksum, assets, restricted)
             if frame.asset_id else "described"}
            for value, frame in zip(entry["styleFrames"], option.style_frames)
        ]
        if option.composition_source:
            entry["compositionSource"] = composition_view(db, record, option.composition_source, assets, restricted)
        if option.id == art.selected_option_id:
            if len({frame.phase for frame in option.style_frames}) < 2:
                issues.append("art_style_states_missing")
            available = [frame for frame in entry["styleFrames"] if frame["status"] == "available"]
            if (len({frame["phase"] for frame in available}) < 2
                    or len({(frame["checksum"], frame.get("atMs") or 0) for frame in available}) < 2):
                issues.append("art_visual_evidence_insufficient")
            if any(frame["status"] in {"changed", "unavailable"} for frame in entry["styleFrames"]):
                issues.append("art_style_frame_changed_or_unavailable")
            if option.reference_decision.strip() and not option.original_application.strip():
                issues.append("art_original_application_missing")
    return {**result, "issues": issues}


def stage_state(recorded, issues):
    if not recorded:
        return "not_recorded"
    return "review" if issues else "recorded"


def project_art_review(db, record, contract):
    cards = SceneCards.model_validate(contract.composition.narrative.get("sceneCards", {})).items
    assets = video_direction.project_assets(db, record) if any(card.art_direction for card in cards) else {}
    restricted = restricted_asset_ids(contract)
    scenes = []
    for card in cards:
        art = art_view(db, record, card.art_direction, assets, restricted)
        scenes.append({"cardId": str(card.id), "title": card.title, "timelineItemIds": card.timeline_item_ids,
                       "selectedOptionId": art["selectedOptionId"], "issues": art["issues"]})
    return {"revision": contract.revision, "scenes": scenes, "issues": [] if cards else ["scene_cards_missing"]}


def production_view(db, record, card_id):
    contract = timeline_editor.expanded_snapshot(record_to_contract(record))
    cards = SceneCards.model_validate(contract.composition.narrative.get("sceneCards", {})).items
    card = next((item for item in cards if item.id == card_id), None)
    if card is None:
        raise ValueError("editorial_scene_not_found")
    assets = video_direction.project_assets(db, record)
    restricted = restricted_asset_ids(contract)
    editorial = timeline_editorial.editorial_view(contract, assets, card_id)["scenes"][0]
    art = art_view(db, record, card.art_direction, assets, restricted)
    selected = next((item for item in art["options"] if item["id"] == art["selectedOptionId"]), None)
    composition = selected.get("compositionSource") if selected else None
    coverage = scene_positions.coverage(card, contract, assets, timeline=scene_sound.native_timeline(contract))
    material_issues = coverage.get("coverage", {})
    material_needs_review = bool(material_issues.get("missingRoles") or material_issues.get("unavailableShotIds")
                                 or "proof_source_unavailable_or_changed" in editorial["issues"])
    sound = sound_reviews(db, record, card_id, assets, restricted)
    current_sound = [item for item in sound if item["current"]]
    reviews = observation_history(db, record, card_id)
    first_viewings = timeline_direction.summarize_first_viewings(reviews)
    active_first_viewings = [entry for entry in first_viewings if entry["revision"] == record.revision
                             and entry["renderJobId"] is None]
    technical = timeline_direction.report(db, record, limit=25)
    metrics = {key: technical[key] for key in (
        "previewQueue", "previewProcessing", "programWindowsRendered", "programWindowsReused",
    )}
    return {
        "documentId": record.id, "revision": record.revision, "cardId": str(card_id), "title": card.title,
        "artDirection": art, "coverage": coverage, "editorial": editorial, "soundReviews": sound,
        "firstViewingResults": first_viewings, "observations": reviews,
        "projectCost": video_direction.project_cost(db, record.id), "projectMetrics": metrics,
        "stages": {
            "art": stage_state(bool(art["options"]), art["issues"]),
            "material": stage_state(bool(card.shots or card.evidence), material_needs_review),
            "composition": stage_state(bool(composition), composition and composition["status"] != "available"),
            "editing": stage_state(bool(card.editorial_decision), editorial["issues"]
                                   or editorial.get("pauseReview", {}).get("issues")),
            "sound": stage_state(bool(card.sound or sound), editorial["sound"]["status"] == "stale"
                                 or bool(sound and not current_sound)
                                 or any(item["assessment"] == "target_missed" for item in current_sound)),
            "firstViewing": "recorded" if active_first_viewings else "pending",
        },
    }


def observation_history(db, record, card_id):
    query = select(VideoDirectionRevision).where(
        VideoDirectionRevision.document_id == record.id, VideoDirectionRevision.operation == timeline_direction.REVIEW,
        VideoDirectionRevision.input_snapshot["firstViewing"]["cardId"].as_string() == str(card_id),
    ).order_by(VideoDirectionRevision.created_at.desc(), VideoDirectionRevision.id.desc()).limit(100)
    return [timeline_direction.review_receipt(row) for row in db.scalars(query)]


def sound_reviews(db, record, card_id, assets, restricted):
    query = select(VideoDirectionRevision).where(
        VideoDirectionRevision.document_id == record.id, VideoDirectionRevision.operation == PAUSE_AUDIO,
        VideoDirectionRevision.input_snapshot["cardId"].as_string() == str(card_id),
    ).order_by(VideoDirectionRevision.created_at.desc(), VideoDirectionRevision.id.desc()).limit(20)
    return [sound_receipt(row, record, assets, restricted) for row in db.scalars(query)]


def sound_receipt(row, record, assets, restricted):
    snapshot = row.input_snapshot
    status = asset_status(snapshot["assetId"], snapshot["checksum"], assets, restricted)
    return {"id": row.id, "revision": row.document_revision, **snapshot, **row.result, "sourceStatus": status,
            "current": row.document_revision == record.revision and status == "available"}


def inspect_pause(db, record, card_id, data):
    if record.revision != data.expected_revision:
        raise ValueError("studio_document_conflict")
    contract = record_to_contract(record)
    assets = video_direction.project_assets(db, record)
    restricted = restricted_asset_ids(contract)
    if asset_status(data.asset_id, data.checksum, assets, restricted) != "available":
        raise ValueError("scene_pause_audio_source_unavailable")
    asset = assets[data.asset_id]
    if not (asset.media_type or "").startswith(("audio/", "video/")):
        raise ValueError("scene_pause_audio_source_unavailable")
    view = timeline_direction.editorial(db, record, card_id)["scenes"][0].get("pauseReview", {})
    if not view.get("durationFrames"):
        raise ValueError("scene_pause_audio_markers_unresolved")
    rate = contract.composition.media_timeline.frame_rate
    ms_per_frame = Fraction(1000 * rate.denominator, rate.numerator)
    length_ms = round(view["resumeFrame"] * ms_per_frame) - round(view["questionFrame"] * ms_per_frame)
    start = data.source_pause_start_ms
    end = start + length_ms
    snapshot = {"cardId": str(card_id), "questionFrame": view["questionFrame"], "resumeFrame": view["resumeFrame"],
                **data.model_dump(mode="json", by_alias=True, exclude={"expected_revision"})}
    key = "scene-pause-audio:" + timeline_editor.digest({"revision": record.revision, **snapshot})
    statement = select(VideoDirectionRevision).where(
        VideoDirectionRevision.document_id == record.id, VideoDirectionRevision.request_key == key,
    )
    with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as source:
        if sha256_file(source) != data.checksum:
            raise ValueError("direction_material_changed")
        if prior := db.scalar(statement):
            return sound_receipt(prior, record, assets, restricted)
        try:
            levels = sequence_review.pause_levels(source, start - data.before_ms, start, end, end + data.after_ms)
        except SubprocessError as error:
            raise ValueError("scene_pause_audio_unreadable") from error
    db.refresh(record, with_for_update=True)
    if record.revision != data.expected_revision:
        raise ValueError("studio_document_conflict")
    baseline, quiet, after = (levels[key]["rmsDbfs"] for key in ("before", "pause", "after"))
    drop = round(baseline - quiet, 1)
    assessment = "measured"
    if data.minimum_drop_db is not None:
        assessment = "target_met" if drop >= data.minimum_drop_db else "target_missed"
    row = VideoDirectionRevision(document_id=record.id, document_revision=record.revision, request_key=key,
        operation=PAUSE_AUDIO, status="succeeded", input_snapshot=snapshot,
        result={"levels": levels, "dropBeforeDb": drop, "returnDb": round(after - quiet, 1), "assessment": assessment})
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        row = db.scalar(statement)
        if row is None:
            raise
    return sound_receipt(row, record, assets, restricted)
