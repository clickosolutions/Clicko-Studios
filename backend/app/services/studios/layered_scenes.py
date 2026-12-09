"""Revision storage and deterministic window compilation for visual compositions."""

import base64
import json
import zlib
from collections import defaultdict
from pathlib import Path

from sqlalchemy import select, update

from ...domain.studios.layered_scene import LayeredScene
from ...domain.studios.video_direction import DirectionRequest
from ...models import CreativeDocument, VideoDirectionRevision
from ...providers.studios import layered_scene_worker
from ...providers.studios.direction_scene import SceneProgram
from . import timeline_editor, video_direction
from .compatibility import record_to_contract

OPERATION = "scene_composition"
WORKER = Path(layered_scene_worker.__file__).read_text(encoding="utf-8")


def serialized(value):
    return value.model_dump(mode="json", by_alias=True)


def current_statement(record, scene_id):
    return select(VideoDirectionRevision).where(
        VideoDirectionRevision.document_id == record.id,
        VideoDirectionRevision.operation == OPERATION,
        VideoDirectionRevision.input_snapshot["sceneId"].as_string() == scene_id,
    )


def read(db, record, scene_id, revision_id=None):
    clause = current_statement(record, scene_id)
    if revision_id:
        clause = clause.where(VideoDirectionRevision.id == revision_id)
    row = db.scalar(clause.order_by(VideoDirectionRevision.created_at.desc()).limit(1))
    if row is None:
        raise ValueError("scene_composition_not_found")
    return row


def view(row):
    return {"sceneId": row.input_snapshot["sceneId"], "compositionRevisionId": row.id,
            "documentRevision": row.document_revision, **row.result,
            "composition": row.input_snapshot["composition"]}


def ordered(frame_keys):
    return sorted(frame_keys, key=lambda key: (key["property"], key["frame"]))


def render_window(scene, start, end, hidden=()):
    """Only include layers and curve segments touching this absolute window."""
    if not 0 <= start < end <= scene.duration_frames:
        raise ValueError("scene_composition_window_outside_scene")
    if set(hidden) - {layer.id for layer in scene.layers}:
        raise ValueError("scene_composition_layer_not_found")

    def window_keys(keys):
        left = [key for key in keys if key["frame"] <= start][-1:]
        interior = [key for key in keys if start < key["frame"] < end]
        right = next((key for key in keys if key["frame"] >= end), None)
        return [*left, *interior, *([right] if right else [])]

    def sample(node):
        value = serialized(node)
        groups = defaultdict(list)
        for key in ordered(value["keyframes"]):
            groups[key["property"]].append(key)
        relevant = []
        for keys in groups.values():
            relevant.extend(window_keys(keys))
        value["keyframes"] = relevant
        if plane := value.get("surfaceKeys"):
            value["surfaceKeys"] = window_keys(sorted(plane, key=lambda key: key["frame"]))
        return value

    sources = []
    layers = []
    nodes = {layer.id: layer for layer in scene.layers}
    visible = {
        layer.id for layer in scene.layers
        if layer.kind != "group" and not layer.mask_only and layer.id not in hidden
        and layer.start_frame < end and (layer.end_frame or scene.duration_frames) > start
    }
    needed = set()

    def include(identifier):
        if identifier in needed:
            return
        needed.add(identifier)
        node = nodes[identifier]
        for dependency in (node.parent_id, node.mask_layer_id):
            if dependency:
                include(dependency)

    for identifier in visible:
        include(identifier)
    for layer in scene.layers:
        if layer.id not in needed:
            continue
        value = sample(layer)
        value.pop("label")
        if layer.id in hidden:
            value["hidden"] = True
        value["endFrame"] = layer.end_frame or scene.duration_frames
        if identifier := value.pop("assetId"):
            if identifier not in sources:
                sources.append(identifier)
            value["sourceIndex"] = sources.index(identifier)
        layers.append(value)
    camera = sample(scene.camera) if any(not layer["screenSpace"] for layer in layers) else serialized(type(scene.camera)())
    return {"background": scene.background, "transparent": scene.transparent, "camera": camera, "layers": layers}, sources


def affected_ranges(previous, scene):
    if previous is None or previous.duration_frames != scene.duration_frames or previous.background != scene.background or previous.transparent != scene.transparent:
        return [{"startFrame": 0, "endFrame": max(scene.duration_frames, previous.duration_frames if previous else 0)}]
    old = {item.id: item for item in previous.layers}
    new = {item.id: item for item in scene.layers}
    pairs = [(old.get(key), new.get(key)) for key in old.keys() | new.keys() if old.get(key) != new.get(key)]
    if [layer.id for layer in scene.layers] != [layer.id for layer in previous.layers]:
        pairs = [(None, item) for item in [*previous.layers, *scene.layers]]

    def intervals(before, after, start, end):
        exclude = {"keyframes", "surface_keys", "label"}
        if before is None or after is None or before.model_dump(exclude=exclude) != after.model_dump(exclude=exclude):
            return [(start, end)]
        old_keys = {(entry.property, entry.frame): entry for entry in before.keyframes}
        new_keys = {(entry.property, entry.frame): entry for entry in after.keyframes}
        old_keys.update({("surface", entry.frame): entry for entry in getattr(before, "surface_keys", ())})
        new_keys.update({("surface", entry.frame): entry for entry in getattr(after, "surface_keys", ())})
        keys = old_keys.keys() | new_keys.keys()
        result = []
        for name, frame in keys:
            if old_keys.get((name, frame)) == new_keys.get((name, frame)):
                continue
            prior = max((at for prop, at in keys if prop == name and at < frame), default=start)
            next_frame = min((at for prop, at in keys if prop == name and at > frame), default=end)
            left, right = max(start, prior), min(end, next_frame)
            if left < right:
                result.append((left, right))
        return result

    raw = []
    for before, after in pairs:
        changes = [item for item in (before, after) if item]
        raw.extend(intervals(before, after, min(item.start_frame for item in changes),
                             max(item.end_frame or scene.duration_frames for item in changes)))
    if previous.camera != scene.camera:
        for item in scene.layers:
            if not item.screen_space:
                raw.extend(intervals(previous.camera, scene.camera, item.start_frame,
                                     item.end_frame or scene.duration_frames))
    result = []
    for start, end in sorted(raw):
        if result and result[-1]["endFrame"] >= start:
            result[-1]["endFrame"] = max(result[-1]["endFrame"], end)
        else:
            result.append({"startFrame": start, "endFrame": end})
    return result


def save(db, record, scene_id, request, key):
    contract = record_to_contract(record)
    timeline_editor.editable(contract)
    # Serialize heads on SQLite and PostgreSQL without creating a montage revision.
    db.execute(update(CreativeDocument).where(CreativeDocument.id == record.id)
               .values(revision=CreativeDocument.revision))
    db.refresh(record)
    request_key = "layered:" + timeline_editor.digest(key)
    fingerprint = timeline_editor.digest({"sceneId": scene_id, "request": serialized(request)})
    retry = db.scalar(select(VideoDirectionRevision).where(
        VideoDirectionRevision.document_id == record.id, VideoDirectionRevision.request_key == request_key,
    ))
    if retry:
        if retry.input_snapshot["digest"] != fingerprint:
            raise ValueError("scene_composition_idempotency_conflict")
        db.commit()
        return retry
    if request.expected_revision != record.revision:
        raise ValueError("studio_document_conflict")
    head = db.scalar(current_statement(record, scene_id).order_by(VideoDirectionRevision.created_at.desc()).limit(1))
    if request.base_composition_revision_id != (head.id if head else None):
        raise ValueError("scene_composition_revision_conflict")
    before = LayeredScene.model_validate(head.input_snapshot["composition"]) if head else None
    scene = request.composition
    if request.changes:
        value = serialized(before)
        for change in request.changes:
            node = (value["camera"] if change.target == "camera" else
                    next((layer for layer in value["layers"] if layer["id"] == change.target), None))
            if node is None or "id" in change.values:
                raise ValueError("scene_composition_layer_not_found")
            node.update(change.values)
        scene = LayeredScene.model_validate(value)
    assets = video_direction.project_assets(db, record)
    checksums = {}
    previous_sources = head.input_snapshot.get("sourceChecksums", {}) if head else {}
    contract = record_to_contract(record)
    for layer in scene.layers:
        if not layer.asset_id or layer.asset_id in checksums:
            continue
        asset = assets.get(layer.asset_id)
        if not asset or not (asset.media_type or "").startswith("image/") or not asset.checksum_sha256:
            raise ValueError("scene_composition_image_unavailable")
        timeline_editor.verify_assembly_usage(db, contract, asset)
        if layer.asset_id in previous_sources and previous_sources[layer.asset_id] != asset.checksum_sha256:
            raise ValueError("scene_composition_source_changed")
        checksums[layer.asset_id] = asset.checksum_sha256
    row = VideoDirectionRevision(
        document_id=record.id, document_revision=record.revision, request_key=request_key,
        operation=OPERATION, status="succeeded",
        input_snapshot={"sceneId": scene_id, "composition": serialized(scene), "digest": fingerprint,
                        "sourceChecksums": checksums},
        result={"parentCompositionRevisionId": head.id if head else None, "affected": affected_ranges(before, scene)},
    )
    db.add(row)
    db.commit()
    return row


def compile_render(scene, start, end, hidden=()):
    window, sources = render_window(scene, start, end, hidden)
    payload = base64.b64encode(zlib.compress(json.dumps(window, sort_keys=True, separators=(",", ":")).encode())).decode()
    code = f"{WORKER}\nimport base64, zlib\nrender(json.loads(zlib.decompress(base64.b64decode({payload!r}))))"
    # On classic timelines the worker can composite this window at any
    # timeline position. The edit clock inside the scene stays absolute.
    return SceneProgram(runtime="python", code=code, width=1080, height=1920, start_frame=start,
                        frames=end-start, total_frames=scene.duration_frames, asset_ids=sources)


def prepare_render(db, record, row, request, key):
    scene = LayeredScene.model_validate(row.input_snapshot["composition"])
    program = compile_render(scene, request.start_frame, request.end_frame, request.hidden_layers)
    assets = video_direction.project_assets(db, record)
    pinned = row.input_snapshot["sourceChecksums"]
    if any(key not in assets or assets[key].checksum_sha256 != pinned[key] for key in program.asset_ids):
        raise ValueError("scene_composition_source_changed")
    lineage = {"sceneId": row.input_snapshot["sceneId"], "compositionRevisionId": row.id,
               "startFrame": request.start_frame, "endFrame": request.end_frame,
               "hiddenLayers": sorted(set(request.hidden_layers)),
               "inspectionFrames": sorted({request.start_frame, (request.start_frame+request.end_frame)//2,
                                           request.end_frame-1})}
    return video_direction.prepare(db, record, DirectionRequest(
        operation="scene", program=program, expected_revision=request.expected_revision, prior_revision_id=row.id,
    ), key, layered_snapshot=lineage)
