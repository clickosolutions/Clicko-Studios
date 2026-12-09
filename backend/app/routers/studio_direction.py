"""Direction tools for the active video assembly studio."""

import hashlib
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import UUID4, ValidationError
from starlette.background import BackgroundTask
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..domain.studios.contracts import AssetReferenceV1, CreativeDocumentV1, ReplaceStudioDocumentRequest, SHA256_PATTERN
from ..domain.studios.layered_scene import Identifier as LayeredSceneIdentifier, RenderLayeredScene, SaveLayeredScene
from ..domain.studios.scene_exchange import BlenderExchangeRequest, SceneExchangeRequest
from ..domain.studios.surface_tracking import SurfaceTrackRequest
from ..domain.studios.scene_cards import (
    AssemblyDraft, EditorialRole, ImportSceneReference, InspectScenePauseSound, SaveAssemblyDraft, SaveSceneCard,
    SaveSceneCoverage, SaveSceneReview, SaveScriptExcerpt, SceneCard, SceneCards,
    SceneEvidence, SceneScript, SceneShot, SceneShotSource, ScriptExcerpt, SearchSceneReferences, VideoPlanningPatch,
    ProductionBudget, RenderSceneSound, SaveProductionBudget, SaveSceneSound, SceneSoundPlan, SceneSoundRevision,
)
from ..domain.studios.video_direction import DirectionRequest, GenerateSoundEffect
from ..models import CreativeDocument, LibraryAsset, Membership, User, VideoDirectionRevision
from ..providers.studios import direction_scene, direction_templates, sequence_review
from ..providers.studios.media_runtime import resolve_tool
from ..security import get_current_user
from ..services.studios import video_direction as direction
from ..services.studios import layered_scenes, music_catalog, scene_exchange, scene_production, scene_sound, sound_generation, timeline_editor
from ..services.studios import editing_resources, scene_materials, scene_positions, scene_reference_intake, scene_reference_search, scene_review_records, sound_materials as audio_catalog
from ..services.studios.compatibility import record_to_contract
from ..services.studios.kernel import replace_document
from ..services.studios.llm_connections import access as workspace_access
from ..services.studios.production_budget import status as production_budget_status
from ..services.studios.speech_runtime import load_speech_runtime_configuration
from ..services.studios.video_repertoire import lookup_catalog, read_card, search_sound_guides
from ..services.object_storage import get_object_storage, sha256_file
from .assets import asset_out, download_asset
from .studios import owned_document

router = APIRouter(prefix="/studios/v1/video/documents/{document_id}/direction", tags=["video-direction"])


def planning_document(db, user, document_id, expected_revision):
    record = owned_document(db, user.id, document_id)
    current = record_to_contract(record)
    if (current.content_type != "video" or current.native_editor_state
            or current.composition.narrative.get("assemblyEngine") != "moneyprinterturbo"):
        raise HTTPException(422, detail={"code": "sequence_scene_cards_unavailable"})
    if current.revision != expected_revision:
        raise HTTPException(409, detail={"code": "studio_document_conflict"})
    return record, current


def persist_planning(db, record, current, user, patch):
    try:
        updated = replace_document(db, record, ReplaceStudioDocumentRequest(
            expected_revision=current.revision, document=current,
        ), user, video_planning=patch)
    except ValueError as error:
        if str(error) == "studio_document_conflict":
            raise HTTPException(409, detail={"code": "studio_document_conflict"}) from error
        raise HTTPException(422, detail={"code": "sequence_planning_invalid"}) from error
    return record_to_contract(updated)


def save_scene_alternatives(db, record, items, previous):
    old_by_id = {item.id: item for item in previous}
    assets = scene_materials.comparison_assets(db, record.workspace_id, items)
    alternatives = []
    verified = set()
    for item in items:
        old = old_by_id.get(item.id)
        if old and old.evidence == item.evidence:
            alternatives.append(old.model_copy(update=item.model_dump(exclude={"evidence"})))
            continue
        window = item.evidence
        asset = assets.get(window.asset_id)
        if not asset:
            raise HTTPException(404, detail={"code": "scene_alternative_unavailable"})
        if asset.checksum_sha256 != window.checksum:
            raise HTTPException(409, detail={"code": "direction_material_changed"})
        with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as source:
            if asset.id not in verified:
                if sha256_file(source) != window.checksum:
                    raise HTTPException(409, detail={"code": "direction_material_changed"})
                verified.add(asset.id)
            sequence_review.probe_window(source, window.start_ms, window.end_ms)
        alternatives.append(scene_materials.alternative_snapshot(item, asset))
    return alternatives


def scene_asset_reference(asset):
    return AssetReferenceV1(id=asset.id, media_type=asset.media_type, checksum=asset.checksum_sha256,
        origin="workspace", rights_status="verified", provenance={"editingResource": scene_materials.resource_metadata(asset)})


def save_scene_shots(db, record, current, items, alternatives, previous):
    old_by_id = {item.id: item for item in previous}
    by_id = {item.id: item for item in alternatives}
    candidates = [by_id[item.alternative_id] for item in items if item.id not in old_by_id and item.alternative_id in by_id]
    assets = scene_materials.comparison_assets(db, record.workspace_id, candidates)
    project_ids = {asset.id for asset in current.assets}
    restricted = scene_materials.restricted_asset_ids(current)
    attachments = []
    shots = []
    for item in items:
        old = old_by_id.get(item.id)
        if old and old.alternative_id == item.alternative_id:
            source = old.source
        else:
            candidate = by_id.get(item.alternative_id)
            if old or candidate is None:
                raise HTTPException(422, detail={"code": "scene_shot_alternative_invalid"})
            access = scene_materials.comparison_access(candidate, assets, project_ids, restricted)
            if access not in {"linked", "attach"}:
                raise HTTPException(409, detail={"code": "scene_shot_material_unavailable"})
            if access == "attach":
                asset = assets[candidate.evidence.asset_id]
                attachments.append(scene_asset_reference(asset))
                project_ids.add(asset.id)
            source = SceneShotSource(evidence=candidate.evidence, clock=candidate.clock, title=candidate.title)
        if source.evidence != item.expected_evidence or source.clock != item.expected_clock:
            raise HTTPException(409, detail={"code": "scene_shot_source_changed"})
        if not source.evidence.start_ms <= item.start_ms < item.end_ms <= source.evidence.end_ms:
            raise HTTPException(422, detail={"code": "scene_shot_outside_source"})
        shots.append(SceneShot(**item.model_dump(exclude={"expected_evidence", "expected_clock"}), source=source))
    return shots, attachments


@router.get("/sequence-review")
def review_sequence(
    document_id: str, asset_id: str, start_ms: int = Query(ge=0), end_ms: int = Query(gt=0),
    expected_checksum: str | None = Query(default=None, pattern=SHA256_PATTERN),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    document = owned_document(db, user.id, document_id)
    assets = direction.project_assets(db, document)
    asset = assets.get(asset_id)
    if not asset or not (asset.media_type or "").startswith("video/"):
        raise HTTPException(404, detail={"code": "sequence_video_not_found"})
    if not 0 < end_ms - start_ms <= 30_000:
        raise HTTPException(422, detail={"code": "sequence_invalid_window"})
    try:
        with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as source:
            if expected_checksum and (asset.checksum_sha256 != expected_checksum or sha256_file(source) != expected_checksum):
                raise HTTPException(409, detail={"code": "direction_material_changed"})
            report = sequence_review.review(source, start_ms, end_ms)
    except ValueError as error:
        code = "sequence_invalid_window" if str(error) == "sequence_invalid_window" else "sequence_unavailable"
        raise HTTPException(422, detail={"code": code}) from error
    except (OSError, subprocess.SubprocessError) as error:
        raise HTTPException(422, detail={"code": "sequence_unavailable"}) from error
    index = direction.analysis_index(db, document, {asset_id: asset})
    end = min(end_ms, index.get(asset_id, {}).get("durationMs", 0))
    analysis = direction.analysis_window(db, document, index, asset_id, start_ms, end) if end > start_ms else None
    return {**report, "assetId": asset_id, "checksum": asset.checksum_sha256, "analysis": analysis}


@router.put("/scene-cards", response_model=CreativeDocumentV1)
def save_scene_card(document_id: str, data: SaveSceneCard,
                    db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record, current = planning_document(db, user, document_id, data.expected_revision)
    narrative = current.composition.narrative
    try:
        cards = SceneCards.model_validate(narrative.get("sceneCards", {}))
        by_id = {card.id: card for card in cards.items}
        previous = by_id.get(data.card.id)
        script = None
        if data.card.script:
            reference = data.card.script
            if previous and previous.script and (previous.script.id, previous.script.version) == (reference.id, reference.version):
                script = previous.script
            else:
                excerpts = SceneScript.model_validate(narrative.get("sceneScript", {})).items
                script = next((entry for entry in excerpts if (entry.id, entry.version) == (reference.id, reference.version)), None)
                if script is None:
                    raise HTTPException(409, detail={"code": "scene_script_changed"})
        evidence = None
        if data.card.evidence:
            window = data.card.evidence
            observation_changed = data.card.observed_action is not None and (
                previous is None or data.card.observed_action != previous.observed_action
                or data.card.evidence_clock != previous.evidence_clock
            )
            if (not data.candidate_checksum and previous and previous.evidence
                    and not observation_changed
                    and previous.evidence.model_dump(exclude={"checksum"}) == window.model_dump()):
                evidence = previous.evidence
            else:
                project_assets = direction.project_assets(db, record)
                asset = project_assets.get(window.asset_id)
                if asset is None and data.attach_from_library:
                    asset = db.scalar(scene_materials.eligible_library_video(record.workspace_id).where(
                        LibraryAsset.id == window.asset_id,
                    ))
                if not asset or not (asset.media_type or "").startswith("video/") or not asset.checksum_sha256:
                    raise HTTPException(404, detail={"code": "sequence_video_not_found"})
                if data.candidate_checksum and data.candidate_checksum != asset.checksum_sha256:
                    raise ValueError("direction_material_changed")
                access = scene_materials.video_access(asset, project_assets, scene_materials.restricted_asset_ids(current))
                if access not in {"linked", "attach"}:
                    raise HTTPException(422, detail={"code": "scene_material_" + access})
                with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as source:
                    if sha256_file(source) != asset.checksum_sha256:
                        raise ValueError("direction_material_changed")
                    sequence_review.probe_window(source, window.start_ms, window.end_ms)
                evidence = SceneEvidence(**window.model_dump(), checksum=asset.checksum_sha256)
                if access == "attach":
                    current = current.model_copy(update={"assets": [*current.assets, scene_asset_reference(asset)]})
        draft = data.card.model_dump(exclude={"evidence", "script", "alternatives"})
        if previous:
            for field in ("external_references", "visual_anchor", "timeline_item_ids", "proof_hold_frames",
                          "editorial_decision", "action_requirement", "art_direction", "direction_intent"):
                if field not in data.card.model_fields_set:
                    draft[field] = getattr(previous, field)
            decision = data.card.editorial_decision
            if decision and previous.editorial_decision and "pause" not in decision.model_fields_set:
                draft["editorial_decision"] = decision.model_copy(update={"pause": previous.editorial_decision.pause})
            if ("observed_action" not in data.card.model_fields_set and evidence is not None
                    and evidence == previous.evidence and data.card.evidence_clock == previous.evidence_clock):
                draft["observed_action"] = previous.observed_action
        if draft.get("observed_action") and evidence is None:
            raise HTTPException(422, detail={"code": "scene_observed_action_requires_evidence"})
        art = data.card.art_direction
        if art is not None and (previous is None or art != previous.art_direction):
            scene_production.validate_art(db, record, current, art, direction.project_assets(db, record))
        if "timeline_item_ids" in data.card.model_fields_set:
            items = scene_sound.timeline_items(scene_sound.native_timeline(timeline_editor.expanded_snapshot(current)))
            if set(data.card.timeline_item_ids) - items.keys():
                raise HTTPException(422, detail={"code": "scene_timeline_item_not_found"})
        alternatives = previous.alternatives if previous else []
        if "alternatives" in data.card.model_fields_set:
            alternatives = save_scene_alternatives(db, record, data.card.alternatives, alternatives)
        card = SceneCard(**draft, evidence=evidence, script=script, alternatives=alternatives,
                         shots=previous.shots if previous else [], sound=previous.sound if previous else None,
                         coverage_intent=previous.coverage_intent if previous else None)
        if by_id.get(card.id) == card:
            return current
        by_id[card.id] = card
        return persist_planning(db, record, current, user, VideoPlanningPatch(
            scene_cards=SceneCards(items=list(by_id.values())),
        ))
    except ValueError as error:
        code = str(error)
        if code in {"studio_document_conflict", "direction_material_changed"}:
            raise HTTPException(409, detail={"code": code}) from error
        if code != "sequence_invalid_window" and not code.startswith("scene_art_"):
            code = "sequence_scene_card_invalid"
        raise HTTPException(422, detail={"code": code}) from error
    except (OSError, subprocess.SubprocessError) as error:
        raise HTTPException(422, detail={"code": "sequence_unavailable"}) from error


@router.put("/scene-cards/{card_id}/shots", response_model=CreativeDocumentV1)
def plan_scene_coverage(document_id: str, card_id: UUID4, data: SaveSceneCoverage,
                        db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record, current = planning_document(db, user, document_id, data.expected_revision)
    cards = SceneCards.model_validate(current.composition.narrative.get("sceneCards", {}))
    card = next((item for item in cards.items if item.id == card_id), None)
    if not card:
        raise HTTPException(404, detail={"code": "scene_card_not_found"})
    shots, attachments = save_scene_shots(db, record, current, data.shots, card.alternatives, card.shots)
    intent = data.intent if "intent" in data.model_fields_set else card.coverage_intent
    if shots == card.shots and intent == card.coverage_intent and not attachments:
        return current
    updated = [item.model_copy(update={"shots": shots, "coverage_intent": intent}) if item.id == card_id else item
               for item in cards.items]
    current = current.model_copy(update={"assets": [*current.assets, *attachments]})
    return persist_planning(db, record, current, user, VideoPlanningPatch(scene_cards=SceneCards(items=updated)))


@router.get("/scene-cards/{card_id}/production")
def read_scene_production(document_id: str, card_id: UUID4,
                          db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    try:
        return scene_production.production_view(db, record, card_id)
    except ValueError as error:
        if str(error) != "editorial_scene_not_found":
            raise
        raise HTTPException(404, detail={"code": str(error)}) from error


@router.post("/scene-cards/{card_id}/sound/inspect-pause")
def inspect_scene_pause_sound(document_id: str, card_id: UUID4, data: InspectScenePauseSound,
                              db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    try:
        return scene_production.inspect_pause(db, record, card_id, data)
    except ValueError as error:
        code = str(error)
        if code == "editorial_scene_not_found":
            status = 404
        else:
            status = 409 if code in {"studio_document_conflict", "direction_material_changed"} else 422
        if not code.startswith(("scene_", "sequence_", "editorial_", "studio_", "direction_", "timeline_")):
            code = "scene_pause_audio_unreadable"
        raise HTTPException(status, detail={"code": code}) from error
    except OSError as error:
        raise HTTPException(422, detail={"code": "scene_pause_audio_unreadable"}) from error


@router.get("/scene-cards/{card_id}/shots")
def read_scene_coverage(document_id: str, card_id: UUID4,
                        db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    contract = record_to_contract(record)
    cards = SceneCards.model_validate(contract.composition.narrative.get("sceneCards", {}))
    card = next((item for item in cards.items if item.id == card_id), None)
    if not card:
        raise HTTPException(404, detail={"code": "scene_card_not_found"})
    assets = direction.project_assets(db, record)
    timeline = scene_sound.native_timeline(timeline_editor.expanded_snapshot(contract))
    result = scene_positions.coverage(card, contract, assets, timeline=timeline)
    choices = scene_materials.comparison_assets(db, record.workspace_id, card.alternatives)
    restricted = scene_materials.restricted_asset_ids(contract)
    return {"revision": contract.revision, **result, "alternatives": [
        {**item.model_dump(mode="json", by_alias=True),
         "access": scene_materials.comparison_access(item, choices, assets, restricted)}
        for item in card.alternatives
    ]}


def sound_basis(card, contract):
    draft = contract.composition.narrative.get("assemblyDraft")
    timeline = scene_sound.native_timeline(timeline_editor.expanded_snapshot(contract))
    return {
        "assembly_fingerprint": hashlib.sha256(json.dumps(draft, sort_keys=True).encode()).hexdigest()
        if draft and timeline is None else None,
        "timeline_fingerprint": scene_sound.timeline_fingerprint(timeline) if timeline is not None else None,
        "script_version": card.script.version if card.script else None,
        "evidence_checksum": card.evidence.checksum if card.evidence else None,
    }


def local_voice_status():
    try:
        config = load_speech_runtime_configuration()
    except ValueError:
        return {"configured": False, "reason": "speech_runtime_configuration_invalid"}
    return {"configured": bool(config and config.runtimes)}


@router.get("/sound-repertoire")
def sound_repertoire(document_id: str, query: str = Query(default="", max_length=600),
                     guide_id: str | None = Query(default=None, max_length=90),
                     db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    owned_document(db, user.id, document_id)
    if guide_id:
        if not guide_id.startswith("som/"):
            raise HTTPException(404, detail={"code": "direction_sound_guide_not_found"})
        guide = read_card(lookup_catalog(), guide_id, 0)
        if guide.get("status") == "missing":
            raise HTTPException(404, detail={"code": "direction_sound_guide_not_found"})
        return guide
    return {"items": search_sound_guides(query, limit=12)}


@router.put("/production-budget", response_model=CreativeDocumentV1)
def set_production_budget(document_id: str, data: SaveProductionBudget,
                          db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record, contract = planning_document(db, user, document_id, data.expected_revision)
    membership = db.scalar(select(Membership).where(
        Membership.user_id == user.id, Membership.workspace_id == record.workspace_id,
    ))
    if not membership or membership.role not in {"Owner", "Admin"}:
        raise HTTPException(403, detail={"code": "production_budget_requires_manager"})
    direction.lock_editing_budget(db, record.workspace_id)
    db.refresh(record)
    if record.revision != data.expected_revision:
        raise HTTPException(409, detail={"code": "studio_document_conflict"})
    state = production_budget_status(db, record)
    if data.cap_microusd < state["committedMicrousd"]:
        raise HTTPException(422, detail={"code": "production_budget_below_commitments"})
    if state["capMicrousd"] == data.cap_microusd:
        return contract
    return persist_planning(db, record, contract, user, VideoPlanningPatch(
        production_budget=ProductionBudget(cap_microusd=data.cap_microusd),
    ))


@router.get("/sound-materials")
def sound_materials(document_id: str, query: str = Query(default="", max_length=180),
                    role: Literal["voice", "music", "effects", "ambience"] | None = None,
                    min_duration_ms: int | None = Query(default=None, ge=1, le=600_000),
                    without_voice: bool = False,
                    db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    contract = record_to_contract(record)
    pool = db.scalars(audio_catalog.eligible_workspace_audio(record.workspace_id)
                      .order_by(LibraryAsset.updated_at.desc()).limit(500))
    return {"items": audio_catalog.search(contract, direction.project_assets(db, record), query, pool=pool,
                                           role=role, min_duration_ms=min_duration_ms, without_voice=without_voice)}


@router.get("/sound-generation/quote")
def quote_sound_generation(document_id: str, duration_seconds: float = Query(ge=0.5, le=120),
                           kind: Literal["sound_effect", "music"] = "sound_effect",
                           db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    try:
        return sound_generation.quote(record, duration_seconds, kind)
    except ValueError as error:
        raise HTTPException(422, detail={"code": str(error)}) from error


@router.get("/licensed-music")
def find_licensed_music(document_id: str, query: str = Query(min_length=2, max_length=180), instrumental: bool = True,
                        db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    try:
        return music_catalog.search(record.workspace_id, query, instrumental=instrumental)
    except ValueError as error:
        raise HTTPException(503, detail={"code": str(error)}) from error


@router.post("/sound-generation", status_code=202)
def generate_sound(document_id: str, data: GenerateSoundEffect,
                   key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
                   db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    workspace_access(db, user.id, record.workspace_id, owner=True)
    try:
        return sound_generation.create(db, record, data, user, key)
    except ValueError as error:
        db.rollback()
        code = str(error)
        raise HTTPException(409 if "conflict" in code or "budget" in code else 422,
                            detail={"code": code}) from error


@router.put("/sound-materials/{asset_id}", response_model=CreativeDocumentV1)
def attach_sound_material(document_id: str, asset_id: str, data: ImportSceneReference,
                          db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record, contract = planning_document(db, user, document_id, data.expected_revision)
    asset = db.scalar(audio_catalog.eligible_workspace_audio(record.workspace_id).where(LibraryAsset.id == asset_id))
    if not asset or not audio_catalog.attachable(asset):
        raise HTTPException(404, detail={"code": "direction_sound_material_unavailable"})
    try:
        scene_reference_intake.ensure_project_usage(contract, asset)
    except ValueError as error:
        raise HTTPException(409, detail={"code": str(error)}) from error
    if any(ref.id == asset_id for ref in contract.assets):
        return contract
    updated = contract.model_copy(update={"assets": [*contract.assets, scene_asset_reference(asset)]})
    return persist_planning(db, record, updated, user, VideoPlanningPatch())


@router.get("/scene-cards/{card_id}/sound")
def read_scene_sound(document_id: str, card_id: UUID4,
                     db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    contract = record_to_contract(record)
    cards = SceneCards.model_validate(contract.composition.narrative.get("sceneCards", {}))
    card = next((item for item in cards.items if item.id == card_id), None)
    if card is None:
        raise HTTPException(404, detail={"code": "scene_card_not_found"})
    query = " ".join((card.sound.intent, card.sound.focus)) if card.sound else " ".join((card.title, card.discovery))
    basis = sound_basis(card, contract)
    assets = direction.project_assets(db, record) if card.sound else {}
    checksums = {key: asset.checksum_sha256 for key, asset in assets.items()}
    locations = scene_sound.sound_locations(
        card, timeline_editor.expanded_snapshot(contract), checksums,
    ) if card.sound else []
    return {"plan": card.sound.model_dump(by_alias=True, mode="json") if card.sound else None,
            "stale": bool(card.sound and any(getattr(card.sound, key) != value for key, value in basis.items())),
            "events": locations,
            "basis": {"documentRevision": contract.revision,
                      "timelineFingerprint": basis["timeline_fingerprint"]},
            "voiceTakes": scene_sound.voice_takes(card, contract, assets) if card.sound else [],
            "localVoice": local_voice_status(),
            "suggestedGuides": search_sound_guides(query)}


@router.put("/scene-cards/{card_id}/sound", response_model=CreativeDocumentV1)
def save_scene_sound(document_id: str, card_id: UUID4, data: SaveSceneSound,
                     db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record, contract = planning_document(db, user, document_id, data.expected_revision)
    cards = SceneCards.model_validate(contract.composition.narrative.get("sceneCards", {}))
    card = next((item for item in cards.items if item.id == card_id), None)
    if card is None:
        raise HTTPException(404, detail={"code": "scene_card_not_found"})
    assets = direction.project_assets(db, record)
    catalog = lookup_catalog()
    if any(guide not in catalog for guide in data.plan.guide_ids):
        raise HTTPException(422, detail={"code": "direction_sound_guide_not_found"})
    for layer in data.plan.layers:
        asset = assets.get(layer.asset_id)
        prefix = "video/" if layer.use_original_audio else "audio/"
        if not asset or not (asset.media_type or "").startswith(prefix):
            raise HTTPException(422, detail={"code": "direction_invalid_audio"})
    if any(not assets[layer.asset_id].checksum_sha256 for layer in data.plan.layers):
        raise HTTPException(422, detail={"code": "direction_invalid_audio"})
    takes = {asset_id for line in data.plan.voice_lines for asset_id in line.take_asset_ids}
    for asset_id in takes:
        if not scene_sound.voice_take_available(contract, assets, asset_id):
            raise HTTPException(422, detail={"code": "direction_voice_take_not_available"})
    timeline = scene_sound.native_timeline(timeline_editor.expanded_snapshot(contract))
    events = scene_sound.resolved_timeline_events(timeline)
    anchor_sources = {}
    for index, layer in enumerate(data.plan.layers):
        if layer.anchor:
            source, issue = scene_sound.anchor_source(card, layer.anchor)
            if issue or source.asset_id not in assets or assets[source.asset_id].checksum_sha256 != source.checksum:
                raise HTTPException(422, detail={"code": "direction_sound_anchor_invalid", "layerIndex": index,
                                                "issue": issue or "source_changed"})
            anchor_sources[index] = source
        if layer.event_anchor:
            anchor = layer.event_anchor
            event = events.get(anchor.marker_id)
            issue = event["issue"] if event else "marker_missing"
            if event and not issue and not 0 <= event["frame"] + anchor.offset_frames < timeline.duration_frames:
                issue = "outside_timeline"
            if issue:
                raise HTTPException(422, detail={"code": "direction_sound_anchor_invalid", "layerIndex": index,
                                                "markerId": anchor.marker_id, "issue": issue})
    plan = SceneSoundRevision(**data.plan.model_dump(), **sound_basis(card, contract), anchor_sources=anchor_sources,
                              source_checksums={key: assets[key].checksum_sha256 for key in
                                                sorted(takes | {layer.asset_id for layer in data.plan.layers})})
    if plan == card.sound:
        return contract
    updated = [item.model_copy(update={"sound": plan}) if item.id == card_id else item for item in cards.items]
    return persist_planning(db, record, contract, user, VideoPlanningPatch(scene_cards=SceneCards(items=updated)))


@router.post("/scene-cards/{card_id}/sound/render", status_code=202)
def render_scene_sound(document_id: str, card_id: UUID4, data: RenderSceneSound, tasks: BackgroundTasks,
                       key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
                       db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record, contract = planning_document(db, user, document_id, data.expected_revision)
    cards = SceneCards.model_validate(contract.composition.narrative.get("sceneCards", {}))
    card = next((item for item in cards.items if item.id == card_id), None)
    if card is None or card.sound is None:
        raise HTTPException(404, detail={"code": "direction_scene_sound_not_found"})
    try:
        request, locations = scene_sound.render_request(
            card, timeline_editor.expanded_snapshot(contract), direction.project_assets(db, record), data,
        )
        snapshot = {"cardId": str(card_id), "plan": card.sound.model_dump(by_alias=True, mode="json"), "events": locations}
        if request.timeline_mix:
            snapshot["timelineFingerprint"] = request.timeline_mix.timeline_fingerprint
        row, created = direction.prepare(db, record, request, key, sound_snapshot=snapshot)
    except ValueError as error:
        db.rollback()
        code = str(error)
        if not code.startswith(("direction_", "scene_reference_")):
            code = "direction_scene_sound_invalid"
        raise HTTPException(409 if code.endswith(("_conflict", "_changed", "_unresolved")) else 422,
                            detail={"code": code}) from error
    if created and row.status == "queued":
        tasks.add_task(direction.execute, row.id)
    return direction.revision_out(row, record.revision)


@router.put("/scene-cards/{card_id}/sound/restore/{revision_id}", response_model=CreativeDocumentV1)
def restore_scene_sound(document_id: str, card_id: UUID4, revision_id: str, data: ImportSceneReference,
                        db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record, contract = planning_document(db, user, document_id, data.expected_revision)
    row = revision_for(db, record, revision_id)
    snapshot = row.input_snapshot.get("sceneSound") or {}
    if snapshot.get("cardId") != str(card_id) or row.status != "succeeded":
        raise HTTPException(404, detail={"code": "direction_scene_sound_revision_not_found"})
    saved = SceneSoundRevision.model_validate(snapshot["plan"])
    cards = SceneCards.model_validate(contract.composition.narrative.get("sceneCards", {}))
    card = next((item for item in cards.items if item.id == card_id), None)
    if card is None:
        raise HTTPException(404, detail={"code": "direction_scene_sound_not_found"})
    for index, source in saved.anchor_sources.items():
        current, issue = scene_sound.anchor_source(card, saved.layers[index].anchor)
        if issue or (current.asset_id, current.checksum) != (source.asset_id, source.checksum):
            raise HTTPException(409, detail={"code": "direction_sound_evidence_changed"})
    assets = direction.project_assets(db, record)
    if any(key not in assets or assets[key].checksum_sha256 != checksum
           for key, checksum in saved.source_checksums.items()):
        raise HTTPException(409, detail={"code": "direction_sound_asset_changed"})
    plan = SceneSoundPlan.model_validate(saved.model_dump(exclude=SceneSoundRevision.model_fields.keys()
                                                          - SceneSoundPlan.model_fields.keys()))
    return save_scene_sound(document_id, card_id, SaveSceneSound(expected_revision=data.expected_revision, plan=plan), db, user)


@router.put("/scene-script", response_model=CreativeDocumentV1)
def save_scene_script(document_id: str, data: SaveScriptExcerpt,
                      db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record, current = planning_document(db, user, document_id, data.expected_revision)
    saved = SceneScript.model_validate(current.composition.narrative.get("sceneScript", {}))
    entries = {entry.id: entry for entry in saved.items}
    previous = entries.get(data.excerpt.id)
    if previous and previous.model_dump(exclude={"version"}) == data.excerpt.model_dump():
        return current
    entries[data.excerpt.id] = ScriptExcerpt(**data.excerpt.model_dump(), version=previous.version + 1 if previous else 1)
    if len(entries) > 100:
        raise HTTPException(422, detail={"code": "scene_script_excerpt_limit"})
    return persist_planning(db, record, current, user, VideoPlanningPatch(scene_script=SceneScript(items=list(entries.values()))))


@router.post("/scene-cards/{card_id}/references/{reference_id}/import")
def import_scene_reference(document_id: str, card_id: UUID4, reference_id: UUID4, data: ImportSceneReference,
                           db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)

    def read_reference(contract):
        if (contract.content_type != "video" or contract.native_editor_state
                or contract.composition.narrative.get("assemblyEngine") != "moneyprinterturbo"):
            raise HTTPException(422, detail={"code": "sequence_scene_cards_unavailable"})
        cards = SceneCards.model_validate(contract.composition.narrative.get("sceneCards", {}))
        for card in cards.items:
            if card.id == card_id:
                for reference in card.external_references:
                    if reference.id == reference_id:
                        return reference
        raise HTTPException(404, detail={"code": "scene_reference_not_found"})

    def existing_import(contract, binding):
        for link in contract.assets:
            if link.provenance.get(scene_reference_intake.BINDING) != binding:
                continue
            asset = db.get(LibraryAsset, link.id)
            if (asset and asset.workspace_id == record.workspace_id and asset.lifecycle_status == "active"
                    and asset.checksum_sha256 == link.checksum and asset.storage_key
                    and (asset.object_metadata or {}).get(scene_reference_intake.BINDING) == binding):
                return {"asset": asset_out(asset), "document": contract, "reused": True}
        return None

    current = record_to_contract(record)
    reference = read_reference(current)
    if reference.usage != "permission_noted":
        raise HTTPException(409, detail={"code": "scene_reference_permission_required"})
    binding = scene_reference_intake.binding(document_id, card_id, reference)
    previous = existing_import(current, binding)
    if previous:
        return previous
    if current.revision != data.expected_revision:
        raise HTTPException(409, detail={"code": "studio_document_conflict"})

    workspace_id = record.workspace_id
    actor_id = user.id
    db.rollback()  # Do not hold a read transaction during external I/O.
    asset = None
    try:
        with TemporaryDirectory(prefix="clicko-scene-reference-") as directory:
            path = Path(directory) / "original"
            metadata, source = scene_reference_intake.prepare(reference, path)
            db.execute(update(CreativeDocument).where(CreativeDocument.id == document_id)
                       .values(revision=CreativeDocument.revision))
            db.refresh(record)
            current = record_to_contract(record)
            if not scene_reference_intake.current_binding(current, binding):
                raise HTTPException(409, detail={"code": "scene_reference_permission_required"})
            previous = existing_import(current, binding)
            if previous:
                db.rollback()
                return previous
            if current.revision != data.expected_revision:
                raise HTTPException(409, detail={"code": "studio_document_conflict"})
            provenance = {scene_reference_intake.BINDING: binding, "sceneReferenceSource": source}
            asset = editing_resources.store_resource(db, workspace_id, reference.title, path, metadata, actor_id, provenance=provenance)
            link = scene_asset_reference(asset)
            link = link.model_copy(update={"provenance": {**link.provenance, **provenance}})
            current = current.model_copy(update={"assets": [*current.assets, link]})
            updated = replace_document(db, record, ReplaceStudioDocumentRequest(expected_revision=current.revision, document=current),
                                       user, commit=False)
            result = {"asset": asset_out(asset), "document": record_to_contract(updated), "reused": False}
            db.commit()
            return result
    except Exception as error:
        stored = (asset.id, asset.storage_backend, asset.storage_key) if asset else None
        db.rollback()
        if stored and not db.get(LibraryAsset, stored[0]):
            get_object_storage(stored[1]).delete(stored[2])
        if isinstance(error, ValueError):
            code = str(error)
            status = 503 if code == "scene_reference_provider_unavailable" else 409 if code in {
                "scene_reference_license_changed", "scene_reference_file_changed", "studio_document_conflict",
            } else 422
            raise HTTPException(status, detail={"code": code if code.startswith(("scene_reference_", "resource_", "studio_"))
                                                else "scene_reference_import_invalid"}) from error
        if isinstance(error, (OSError, subprocess.SubprocessError)):
            raise HTTPException(503, detail={"code": "scene_reference_provider_unavailable"}) from error
        raise


@router.put("/assembly-draft", response_model=CreativeDocumentV1)
def save_assembly_draft(document_id: str, data: SaveAssemblyDraft,
                        db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record, current = planning_document(db, user, document_id, data.expected_revision)
    assets = direction.project_assets(db, record)
    if any(key not in assets or not assets[key].checksum_sha256 for key in data.assembly.asset_ids):
        raise HTTPException(422, detail={"code": "sequence_draft_material_not_found"})
    if any(not (assets[clip.asset_id].media_type or "").startswith("video/") for clip in data.assembly.clips):
        raise HTTPException(422, detail={"code": "sequence_draft_video_required"})
    try:
        for key in data.assembly.asset_ids:
            scene_reference_intake.ensure_project_usage(current, assets[key])
    except ValueError as error:
        raise HTTPException(409, detail={"code": str(error)}) from error
    checksums = {key: assets[key].checksum_sha256 for key in sorted(data.assembly.asset_ids)}
    draft = AssemblyDraft(assembly=data.assembly, cues=data.cues, checksums=checksums)
    if draft.model_dump(mode="json", by_alias=True) == current.composition.narrative.get("assemblyDraft"):
        return current
    return persist_planning(db, record, current, user, VideoPlanningPatch(assembly_draft=draft))


@router.get("/scene-positions")
def read_scene_positions(document_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    contract = record_to_contract(record)
    narrative = contract.composition.narrative
    cards = SceneCards.model_validate(narrative.get("sceneCards", {}))
    draft = AssemblyDraft.model_validate(narrative["assemblyDraft"]) if narrative.get("assemblyDraft") else None
    assets = direction.project_assets(db, record)
    checksums = {key: asset.checksum_sha256 for key, asset in assets.items()}
    latest = scene_review_records.latest(db, document_id)
    restricted = scene_materials.restricted_asset_ids(contract)
    comparison = scene_materials.comparison_assets(db, record.workspace_id, (item for card in cards.items for item in card.alternatives))
    positions = {}
    timeline = scene_sound.native_timeline(timeline_editor.expanded_snapshot(contract))
    for card in cards.items:
        key = str(card.id)
        positions[key] = scene_positions.positions(card.evidence, card.evidence_clock, draft, checksums)
        if card.timeline_item_ids:
            positions[key]["timelineItems"] = scene_sound.timeline_item_positions(
                timeline, card.timeline_item_ids,
            )
            positions[key]["proofHoldFrames"] = card.proof_hold_frames
        if key in latest:
            positions[key]["reviewStatus"] = scene_review_records.status(latest[key], card, assets, restricted)
        if card.alternatives:
            positions[key]["alternativeAccess"] = {str(item.id): scene_materials.comparison_access(item, comparison, assets, restricted)
                                                    for item in card.alternatives}
    return positions


@router.get("/scene-cards/{card_id}/reviews")
def list_scene_reviews(document_id: str, card_id: UUID4, before: str | None = None, current_only: bool = False,
                       db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    contract = record_to_contract(record)
    card = next((item for item in SceneCards.model_validate(contract.composition.narrative.get("sceneCards", {})).items
                 if item.id == card_id), None)
    statement = scene_review_records.reviews(document_id).where(scene_review_records.CARD_ID == str(card_id))
    if current_only:
        if not card or not card.evidence:
            return {"items": [], "next": None}
        saved_evidence = VideoDirectionRevision.input_snapshot["evidence"]
        statement = statement.where(
            saved_evidence["assetId"].as_string() == card.evidence.asset_id,
            saved_evidence["checksum"].as_string() == card.evidence.checksum,
            saved_evidence["startMs"].as_integer() == card.evidence.start_ms,
            saved_evidence["endMs"].as_integer() == card.evidence.end_ms,
            VideoDirectionRevision.input_snapshot["clock"].as_string() == card.evidence_clock,
        )
    if before:
        cursor = db.scalar(statement.where(VideoDirectionRevision.id == before))
        if not cursor:
            raise HTTPException(404, detail={"code": "scene_review_not_found"})
        statement = statement.where((VideoDirectionRevision.created_at < cursor.created_at) | (
            (VideoDirectionRevision.created_at == cursor.created_at) & (VideoDirectionRevision.id < cursor.id)
        ))
    rows = db.scalars(statement.order_by(VideoDirectionRevision.created_at.desc(), VideoDirectionRevision.id.desc()).limit(31)).all()
    assets = direction.project_assets(db, record)
    restricted = scene_materials.restricted_asset_ids(contract)
    return {"items": [scene_review_records.view(row, card, assets, restricted) for row in rows[:30]],
            "next": rows[29].id if len(rows) > 30 else None}


@router.post("/scene-cards/{card_id}/reviews")
def save_scene_review(document_id: str, card_id: UUID4, data: SaveSceneReview,
                      db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record, current = planning_document(db, user, document_id, data.expected_revision)
    cards = SceneCards.model_validate(current.composition.narrative.get("sceneCards", {}))
    card = next((item for item in cards.items if item.id == card_id), None)
    if not card or card.evidence != data.evidence or card.evidence_clock != data.clock:
        raise HTTPException(409, detail={"code": "scene_review_evidence_changed"})
    assets = direction.project_assets(db, record)
    restricted = scene_materials.restricted_asset_ids(current)
    asset = assets.get(data.evidence.asset_id)
    if not asset or scene_materials.video_access(asset, assets, restricted) != "linked":
        raise HTTPException(409, detail={"code": "scene_review_material_unavailable"})
    try:
        with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as source:
            if asset.checksum_sha256 != data.evidence.checksum or sha256_file(source) != data.evidence.checksum:
                raise HTTPException(409, detail={"code": "direction_material_changed"})
    except (OSError, ValueError) as error:
        raise HTTPException(409, detail={"code": "scene_review_material_unavailable"}) from error

    db.refresh(record, with_for_update=True)
    if record.revision != data.expected_revision:
        raise HTTPException(409, detail={"code": "studio_document_conflict"})
    db.refresh(asset)
    if asset.lifecycle_status != "active" or not asset.storage_key or scene_materials.video_access(asset, assets, restricted) != "linked":
        raise HTTPException(409, detail={"code": "scene_review_material_unavailable"})
    if asset.checksum_sha256 != data.evidence.checksum:
        raise HTTPException(409, detail={"code": "direction_material_changed"})

    snapshot = {"cardId": str(card_id), "evidence": data.evidence.model_dump(by_alias=True),
                "clock": card.evidence_clock, "materialTitle": asset.title}
    result = data.model_dump(mode="json", by_alias=True, exclude={"id", "expected_revision", "evidence", "clock"})
    if not data.moments:
        result.pop("moments")
    request_key = "scene-review:" + str(data.id)
    statement = scene_review_records.reviews(document_id).where(VideoDirectionRevision.request_key == request_key)
    row = db.scalar(statement)
    if not row:
        row = VideoDirectionRevision(document_id=document_id, document_revision=record.revision,
            request_key=request_key, operation=scene_review_records.OPERATION, status="succeeded",
            input_snapshot=snapshot, result=result)
        db.add(row)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            row = db.scalar(statement)
            if not row:
                raise
    if any(row.input_snapshot[key] != snapshot[key] for key in ("cardId", "evidence", "clock")) or row.result != result:
        raise HTTPException(409, detail={"code": "scene_review_request_conflict"})
    return scene_review_records.view(row, card, assets, restricted)


@router.get("/scene-materials")
def find_scene_materials(
    document_id: str, q: str = Query(default="", max_length=1000), role: EditorialRole | None = None,
    scope: Literal["project", "workspace"] = "workspace", exclude_card: str | None = Query(default=None, max_length=36),
    card_id: UUID4 | None = None,
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    record = owned_document(db, user.id, document_id)
    contract = record_to_contract(record)
    requirement = None
    if card_id is not None:
        cards = SceneCards.model_validate(contract.composition.narrative.get("sceneCards", {})).items
        card = next((entry for entry in cards if entry.id == card_id), None)
        if card is None:
            raise HTTPException(404, detail={"code": "scene_card_not_found"})
        if not q.strip():
            q = card.material_gap or card.visual_proof or card.discovery
        requirement = card.action_requirement
        if role is None and requirement is None:
            role = card.editorial_role
    items = scene_materials.search(
        db, record, set(direction.project_assets(db, record)), scene_materials.restricted_asset_ids(contract),
        q, role, exclude_card, scope == "project", requirement=requirement,
    )
    result = {"items": items}
    if requirement is not None:
        result["actionSearch"] = scene_materials.action_search_summary(requirement, items)
    return result


@router.post("/scene-reference-search")
def search_scene_references(document_id: str, data: SearchSceneReferences,
                            db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    owned_document(db, user.id, document_id)
    try:
        return scene_reference_search.search(data)
    except ValueError as error:
        if str(error) == "scene_reference_search_terms_required":
            raise HTTPException(422, detail={"code": str(error)}) from error
        raise HTTPException(503, detail={"code": "scene_reference_search_unavailable"}) from error


def revision_for(db, document, revision_id):
    row = db.get(VideoDirectionRevision, revision_id)
    if not row or row.document_id != document.id:
        raise HTTPException(404, detail={"code": "direction_revision_not_found"})
    return row


def layered_scene_error(error):
    code = str(error)
    if code == "scene_composition_not_found":
        return HTTPException(404, detail={"code": code})
    if not code.startswith(("scene_", "studio_", "direction_")) or "\n" in code:
        code = "scene_composition_invalid"
    status = 409 if "conflict" in code else 429 if code.endswith("_rate_limited") else 422
    return HTTPException(status, detail={"code": code})


def require_scene_manager(db, user, document):
    membership = db.scalar(select(Membership).where(
        Membership.user_id == user.id, Membership.workspace_id == document.workspace_id,
    ))
    if not membership or membership.role not in {"Owner", "Admin"}:
        raise HTTPException(403, detail={"code": "direction_scene_requires_manager"})


@router.get("/compositions/{scene_id}")
def read_layered_scene(
    document_id: str, scene_id: LayeredSceneIdentifier,
    revision_id: str | None = Query(default=None, min_length=1, max_length=36),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    document = owned_document(db, user.id, document_id)
    try:
        return layered_scenes.view(layered_scenes.read(db, document, scene_id, revision_id))
    except ValueError as error:
        raise layered_scene_error(error) from error


@router.put("/compositions/{scene_id}")
def save_layered_scene(
    document_id: str, scene_id: LayeredSceneIdentifier, data: SaveLayeredScene,
    key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    document = owned_document(db, user.id, document_id)
    try:
        return layered_scenes.view(layered_scenes.save(db, document, scene_id, data, key))
    except ValueError as error:
        db.rollback()
        raise layered_scene_error(error) from error


@router.post("/compositions/{scene_id}/render", status_code=202)
def render_layered_scene(
    document_id: str, scene_id: LayeredSceneIdentifier, data: RenderLayeredScene, tasks: BackgroundTasks,
    key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    document = owned_document(db, user.id, document_id)
    require_scene_manager(db, user, document)
    try:
        composition = layered_scenes.read(db, document, scene_id, data.composition_revision_id)
        row, created = layered_scenes.prepare_render(db, document, composition, data, key)
    except ValueError as error:
        db.rollback()
        raise layered_scene_error(error) from error
    if created and row.status == "queued":
        tasks.add_task(direction.execute, row.id)
    return direction.revision_out(row, document.revision)


@router.post("/surfaces/chroma")
def prepare_chroma_surface(
    document_id: str, data: SurfaceTrackRequest,
    key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    from ..services.studios import surface_tracking

    document = owned_document(db, user.id, document_id)
    try:
        return surface_tracking.prepare(db, document, data, key)
    except TimeoutError as error:
        db.rollback()
        raise HTTPException(504, detail={"code": "scene_surface_timeout"}) from error
    except ValueError as error:
        db.rollback()
        if str(error) == "scene_surface_runtime_unavailable":
            raise HTTPException(503, detail={"code": str(error)}) from error
        raise layered_scene_error(error) from error


def exchange_error(error):
    code = str(error)
    if code == "scene_exchange_not_found" or code == "scene_exchange_card_not_found":
        return HTTPException(404, detail={"code": code})
    if "conflict" in code or code == "direction_material_changed":
        return HTTPException(409, detail={"code": code})
    if code == "scene_exchange_size_limit":
        return HTTPException(413, detail={"code": code})
    if not code.startswith(("scene_exchange_", "timeline_")) or "\n" in code or len(code) > 120:
        code = "scene_exchange_invalid_media"
    return HTTPException(503 if code.endswith("_runtime_unavailable") else 422, detail={"code": code})


def stage_exchange_files(directory, uploads):
    from re import fullmatch

    paths = []
    size = 0
    for index, upload in enumerate(uploads):
        suffix = Path(upload.filename or "").suffix.lower()
        if not fullmatch(r"\.[a-z0-9]{1,8}", suffix):
            raise ValueError("scene_exchange_media_type")
        path = Path(directory) / f"material-{index}{suffix}"
        with path.open("wb") as output:
            while chunk := upload.file.read(1024**2):
                size += len(chunk)
                if size > scene_exchange.LIMIT_BYTES:
                    raise ValueError("scene_exchange_size_limit")
                output.write(chunk)
        paths.append(path)
    return paths


@router.get("/scene-cards/{card_id}/exchange")
def scene_exchange_history(document_id: str, card_id: UUID4, before: str | None = None,
                           db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    try:
        return scene_exchange.history(db, record, card_id, before)
    except ValueError as error:
        raise exchange_error(error) from error


@router.get("/scene-cards/{card_id}/exchange/brief")
def scene_exchange_brief(document_id: str, card_id: UUID4, revision: int = Query(ge=1),
                         source_asset_id: list[str] = Query(default=[], max_length=24),
                         package: bool = False, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    record = owned_document(db, user.id, document_id)
    directory = None
    try:
        manifest = scene_exchange.brief(db, record, card_id, revision, source_asset_id)
        if not package:
            return manifest
        directory = TemporaryDirectory(prefix="clicko-scene-package-")
        target = Path(directory.name) / "cena-clicko.zip"
        scene_exchange.bundle(db, record, manifest, target)
        return FileResponse(target, filename=target.name, media_type="application/zip",
                            headers={"Cache-Control": "private, no-store"},
                            background=BackgroundTask(directory.cleanup))
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        if directory is not None:
            directory.cleanup()
        raise exchange_error(error) from error


@router.post("/scene-cards/{card_id}/exchange", status_code=201)
def register_scene_exchange(
    document_id: str, card_id: UUID4, manifest: str = Form(max_length=30_000),
    media: list[UploadFile] = File(default=[]), source: UploadFile | None = File(default=None),
    key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    record = owned_document(db, user.id, document_id)
    try:
        data = SceneExchangeRequest.model_validate_json(manifest)
        if len(media) != len(data.targets):
            raise ValueError("scene_exchange_files_do_not_match_targets")
        with TemporaryDirectory(prefix="clicko-scene-exchange-") as directory:
            paths = stage_exchange_files(directory, [*media, *([source] if source is not None else [])])
            return scene_exchange.register(db, record, card_id, data, key, paths[:len(media)],
                                           paths[-1] if source is not None else None)
    except ValidationError as error:
        raise HTTPException(422, detail={"code": "scene_exchange_invalid_request"}) from error
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        db.rollback()
        raise exchange_error(error) from error


@router.post("/scene-cards/{card_id}/exchange/blender", status_code=202)
def render_blender_exchange(
    document_id: str, card_id: UUID4, data: BlenderExchangeRequest,
    key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    from ..services.studios import scene_blender
    from ..services.studios.jobs import job_out
    from .studio_video import dispatch

    record = owned_document(db, user.id, document_id)
    require_scene_manager(db, user, record)
    try:
        job, created = scene_blender.submit(db, record, user, card_id, data, key)
        if created:
            try:
                dispatch(job)
            except Exception:
                job.status, job.error_code, job.error_message = (
                    "failed", "queue_unavailable", "O processamento do Blender não está disponível.",
                )
                db.commit()
        return job_out(job)
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        db.rollback()
        raise exchange_error(error) from error


@router.get("")
def history(document_id: str, before: str | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    document = owned_document(db, user.id, document_id)
    query = select(VideoDirectionRevision).where(
        VideoDirectionRevision.document_id == document_id,
        VideoDirectionRevision.input_snapshot["request"].as_string().is_not(None),
    )
    if before:
        cursor = revision_for(db, document, before)
        query = query.where((VideoDirectionRevision.created_at < cursor.created_at) | (
            (VideoDirectionRevision.created_at == cursor.created_at) & (VideoDirectionRevision.id < cursor.id)
        ))
    rows = db.scalars(query.order_by(VideoDirectionRevision.created_at.desc(), VideoDirectionRevision.id.desc()).limit(41)).all()
    available = bool(direction.credential(db, document.workspace_id))
    return {
        "items": [direction.revision_out(row, document.revision) for row in rows[:40]],
        "next": rows[39].id if len(rows) > 40 else None,
        "claudeAvailable": available,
        "projectCost": direction.project_cost(db, document.id),
        "productionBudget": production_budget_status(db, document),
        "remainingUsd": direction.budget_status(db) if available else None,
        "motionClaudeAvailable": direction.phase_caps()["motion"] > 0,
        "sceneAvailable": bool(direction_scene.image_id()),
        "templateAvailable": bool(direction_templates.image_id()),
        "analysisAvailable": direction.analysis_available(),
    }


@router.post("", status_code=202)
def submit(
    document_id: str, data: DirectionRequest, tasks: BackgroundTasks,
    key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    document = owned_document(db, user.id, document_id)
    if data.operation == "scene":
        require_scene_manager(db, user, document)
    try:
        row, created = direction.prepare(db, document, data, key)
    except ValueError as error:
        db.rollback()
        status = 409 if "conflict" in str(error) else 429 if str(error).endswith("_rate_limited") else 422
        raise HTTPException(status, detail={"code": str(error)}) from error
    if created and row.status == "queued":
        settings = get_settings()
        if data.operation == "analyze" and settings.studio_isolated_queues_enabled and not settings.celery_task_always_eager:
            from ..tasks import execute_video_edit_analysis

            try:
                execute_video_edit_analysis.apply_async(args=[row.id], queue="studio.media.cpu")
            except Exception:
                row.status = "failed"
                row.result = {"error": "direction_analysis_queue_unavailable"}
                db.commit()
        else:
            tasks.add_task(direction.execute, row.id)
    return direction.revision_out(row, document.revision)


@router.post("/{revision_id}/cancel")
def cancel(
    document_id: str, revision_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    document = owned_document(db, user.id, document_id)
    direction.lock_editing_budget(db, document.workspace_id)
    row = revision_for(db, document, revision_id)
    if row.status in {"queued", "running", "cancel_requested"}:
        row.status = "cancel_requested" if row.status != "queued" else "cancelled"
        db.commit()
    return direction.revision_out(row, document.revision)


@router.get("/{revision_id}/{asset_id}/content", response_model=None)
def content(
    document_id: str, revision_id: str, asset_id: str,
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    document = owned_document(db, user.id, document_id)
    row = revision_for(db, document, revision_id)
    if not any(media["assetId"] == asset_id for media in row.result.get("media", [])):
        raise HTTPException(404, detail={"code": "direction_asset_not_found"})
    response = download_asset(asset_id, db, user)
    if response.status_code == 200 and "content-disposition" in response.headers:
        del response.headers["content-disposition"]
    return response


@router.get("/{revision_id}/analysis")
def read_analysis(document_id: str, revision_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    document = owned_document(db, user.id, document_id)
    row = revision_for(db, document, revision_id)
    if "analysis" not in row.result:
        raise HTTPException(404, detail={"code": "direction_analysis_not_found"})
    return row.result["analysis"]


@router.get("/{revision_id}/pauses/{index}/preview")
def pause_preview(document_id: str, revision_id: str, index: int,
                  db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    document = owned_document(db, user.id, document_id)
    row = revision_for(db, document, revision_id)
    report = row.result.get("analysis")
    if not report or not 0 <= index < len(report["pauses"]):
        raise HTTPException(404, detail={"code": "direction_pause_not_found"})
    asset = direction.project_assets(db, document).get(report["assetId"])
    if not asset or asset.checksum_sha256 != report["checksum"]:
        raise HTTPException(409, detail={"code": "direction_material_changed"})
    pause = report["pauses"][index]
    start = max(0, pause["startMs"] - 400)
    end = min(start + 8000, report["durationMs"], pause["endMs"] + 400)
    try:
        with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as source:
            if sha256_file(source) != report["checksum"]:
                raise HTTPException(409, detail={"code": "direction_material_changed"})
            audio = subprocess.check_output([
                resolve_tool("ffmpeg"), "-nostdin", "-v", "error", "-ss", str(start / 1000),
                "-protocol_whitelist", "file,pipe", "-i", str(source), "-t", str((end - start) / 1000),
                "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-f", "wav", "pipe:1",
            ], timeout=20, stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        raise HTTPException(422, detail={"code": "direction_pause_preview_unavailable"}) from error
    return Response(audio, media_type="audio/wav", headers={"Cache-Control": "private, no-store"})
