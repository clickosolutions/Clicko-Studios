"""Blender authoring inside a job-scoped container and import into the native edit."""

import hashlib
import json
from pathlib import Path
import shutil
import tempfile

from ...domain.studios.editing_resources import ResourceMetadataV1
from ..object_storage import get_object_storage, sha256_file
from .media_storage import scoped_asset, write_asset
from .craft_direction import stage_material
from .editing_resources import analysis_only, store_resource
# Re-exported for craft_agent's spatial-workflow capability check.
from ...providers.studios.blender_runtime import availability as availability, build_local, render_local

BLEND = "application/x-blender"


def copy_asset(db, record, asset_id, destination):
    asset = scoped_asset(db, record.workspace_id, asset_id)
    if analysis_only(asset) or (asset.object_metadata or {}).get("rightsStatus") == "restricted":
        raise ValueError("craft_analysis_asset_not_production")
    if asset.size_bytes > 100 * 1024 * 1024:
        raise ValueError("craft_blender_input_too_large")
    with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as source:
        if sha256_file(source) != asset.checksum_sha256:
            raise ValueError("craft_asset_checksum_mismatch")
        shutil.copyfile(source, destination)
    return asset


def create_scene(db, record, job, draft, args, image):
    script = args["script"]
    if not isinstance(script, str) or not 1 <= len(script) <= 30000:
        raise ValueError("craft_blender_script_invalid")
    inputs = args.get("assetIds", [])
    if not isinstance(inputs, list) or len(inputs) > 12:
        raise ValueError("craft_blender_inputs_invalid")
    parent = None
    with tempfile.TemporaryDirectory(prefix="clicko-blend-") as folder:
        root = Path(folder)
        if args.get("baseSceneId"):
            parent = copy_asset(db, record, args["baseSceneId"], root / "base.blend")
            if parent.media_type != BLEND:
                raise ValueError("craft_blender_scene_required")
        for identifier in inputs:
            asset = scoped_asset(db, record.workspace_id, identifier)
            suffix = Path(asset.storage_key).suffix.lower()
            if suffix not in {".png", ".jpg", ".jpeg", ".webp", ".glb", ".hdr"}:
                raise ValueError("craft_blender_input_format_invalid")
            copy_asset(db, record, identifier, root / (asset.id + suffix))
        receival = {"base": parent.checksum_sha256 if parent else None, "inputs": sorted(inputs),
                     "script": hashlib.sha256(script.encode()).hexdigest(), "build": image}
        key = hashlib.sha256(json.dumps(receival, sort_keys=True).encode()).hexdigest()
        previous = (job.result_payload or {}).get("blenderScenes", {})
        if key in previous:
            return previous[key]
        path = build_local(root, script, image, draft.deadline, base="base.blend" if parent else None)
        asset, _, _ = write_asset(db, record, path, suffix=".blend", media_type=BLEND,
                                  asset_type="document", metadata={"craftBlenderScene": receival},
                                  title=args.get("label", "Cena Blender")[:120])
        db.flush()
        info = {"sceneId": asset.id, "checksumSha256": asset.checksum_sha256, "providerChargeUsd": 0,
                "instruction": "Use this scene ID for render_blender_shot or as baseSceneId for a revision."}
        job.result_payload = {**job.result_payload, "blenderScenes": {**previous, key: info}}
        db.commit()
        return info


def dimensions(args):
    result = {key: args[key] for key in ("width", "height", "fps", "startFrame", "endFrame")}
    if any(type(value) is not int for value in result.values()):
        raise ValueError("craft_blender_render_range_invalid")
    w, h, fps, start, end = result.values()
    if not (32 <= w <= 1920 and 32 <= h <= 1920 and w % 2 == h % 2 == 0
            and 12 <= fps <= 60 and 1 <= start <= end <= 1800 and end - start < 480):
        raise ValueError("craft_blender_render_range_invalid")
    alpha = args.get("alpha", False)
    quality = args.get("quality", "preview")
    if type(alpha) is not bool or quality not in {"preview", "final"}:
        raise ValueError("craft_blender_render_options_invalid")
    return {**result, "alpha": alpha, "samples": 12 if quality == "preview" else 64, "quality": quality}


def render_shot(db, record, job, user, draft, manifests, args, image):
    settings = dimensions(args)
    scene = scoped_asset(db, record.workspace_id, args["sceneId"])
    if scene.media_type != BLEND:
        raise ValueError("craft_blender_scene_required")
    key = hashlib.sha256(json.dumps([scene.checksum_sha256, image, settings], sort_keys=True).encode()).hexdigest()
    acquisition = "blender:" + key
    previous = (job.result_payload or {}).get("acquiredSources", {}).get(acquisition)
    if previous:
        return previous
    root = draft.directory / "blender" / key
    root.mkdir(parents=True, exist_ok=True)
    copy_asset(db, record, scene.id, root / "scene.blend")
    path = render_local(root, image, settings, draft.deadline)
    asset = store_resource(db, record.workspace_id, args.get("label", "Plano Blender")[:120], path,
                           ResourceMetadataV1(kind="video", usageEvidence="Cena original criada nesta edição."),
                           user.id, provenance={"craftBlenderSource": {"assetId": scene.id, "settings": settings}})
    seconds = (settings["endFrame"] - settings["startFrame"] + 1) / settings["fps"]
    return stage_material(db, job, draft, manifests, asset, acquisition, {
        "assetId": asset.id, "mediaType": asset.media_type, "sceneId": scene.id, "durationSeconds": seconds,
        "settings": settings, "providerChargeUsd": 0,
    })
