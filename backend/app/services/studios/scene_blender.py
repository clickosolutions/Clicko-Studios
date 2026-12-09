"""Queue Blender image renders without enabling the legacy Craft editor."""

from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from time import monotonic

from sqlalchemy import select

from ...config import get_settings
from ...domain.studios.contracts import CreateGenerationJobRequest
from ...domain.studios.scene_exchange import BlenderExchangeRequest, SceneExchangeRequest
from ...models import CreativeDocument, StudioGenerationJob
from ...providers.studios import blender_runtime, blender_spool
from ..object_storage import get_object_storage, sha256_file
from . import scene_exchange, timeline_editor
from .jobs import create_job
from .media_storage import scoped_asset

JOB = "scene_blender_render"
PROVIDER = "local.blender-scene-v1"


def available_image():
    settings = get_settings()
    if settings.studio_isolated_queues_enabled and not settings.celery_task_always_eager:
        digest = settings.studio_blender_runtime_digest
        if blender_spool.available(settings.studio_blender_spool, digest):
            return "spool:" + digest
        return None
    if settings.environment == "production":
        return None
    return blender_runtime.availability()


def basis(db, record, scene_id, data):
    contract, _, timeline, _, slots = scene_exchange.scene_basis(record, scene_id, data.expected_revision)
    track, clip = scene_exchange.target_slot(slots, data.target)
    if track.kind == "audio" or data.target.source_start_frame + clip.timeline.duration_frames > data.render_frames:
        raise ValueError("scene_exchange_blender_invalid_range")
    scene_exchange.check_original_audio(db, record, track, clip)
    previous = scene_exchange.result_row(db, record, scene_id, data.previous_exchange_id)
    source = next((entry for entry in previous.result["media"] if entry["role"] == "project"), None)
    if previous.result["tool"] != "blender" or source is None:
        raise ValueError("scene_exchange_blender_project_required")
    asset = scoped_asset(db, record.workspace_id, source["assetId"], source["checksumSha256"])
    if Path(asset.storage_key).suffix.lower() != ".blend":
        raise ValueError("scene_exchange_blender_project_required")
    pins = previous.result["sourceChecksums"]
    if pins != scene_exchange.source_pins(db, record, contract, pins):
        raise ValueError("direction_material_changed")
    return contract, timeline, asset, pins


def submit(db, record, user, scene_id, data, key):
    key = "blender:" + timeline_editor.digest([record.id, str(scene_id), key])
    request = data.model_dump(mode="json", by_alias=True)
    job = db.scalar(select(StudioGenerationJob).where(
        StudioGenerationJob.workspace_id == record.workspace_id,
        StudioGenerationJob.job_type == JOB, StudioGenerationJob.idempotency_key == key,
    ))
    if job:
        if job.document_id != record.id or job.request_payload["request"] != request:
            raise ValueError("scene_exchange_idempotency_conflict")
        return job, False
    image = available_image()
    if image is None:
        raise ValueError("scene_exchange_blender_runtime_unavailable")
    _, _, asset, _ = basis(db, record, scene_id, data)
    return create_job(db, CreateGenerationJobRequest(
        workspace_id=record.workspace_id, document_id=record.id, job_type=JOB, provider=PROVIDER,
        request={"sceneId": str(scene_id), "request": request, "image": image, "checksum": asset.checksum_sha256},
        correlation_id=key,
    ), key, user, trusted_scene_blender=True)


def execute(db, job, progress, cancelled):
    record = db.get(CreativeDocument, job.document_id)
    if record is None or record.workspace_id != job.workspace_id:
        raise ValueError("scene_exchange_not_found")
    payload = job.request_payload
    scene_id = payload["sceneId"]
    data = BlenderExchangeRequest.model_validate(payload["request"])
    contract, timeline, asset, pins = basis(db, record, scene_id, data)
    if asset.checksum_sha256 != payload["checksum"]:
        raise ValueError("direction_material_changed")
    page = contract.composition.pages[0]
    if not (32 <= page.width <= 1920 and 32 <= page.height <= 1920 and page.width % 2 == page.height % 2 == 0):
        raise ValueError("scene_exchange_blender_picture_size")
    # Blender's fps field is bounded. Use an equivalent base for rational rates.
    rate = timeline.frame_rate
    fps = round(rate.numerator / rate.denominator)
    settings = {"startFrame": data.blender_start_frame, "endFrame": data.blender_start_frame + data.render_frames - 1,
                "width": page.width, "height": page.height, "fps": fps,
                "fpsBase": fps * rate.denominator / rate.numerator,
                "alpha": data.target.alpha, "samples": data.samples, "requirePacked": True}
    request = SceneExchangeRequest(expected_revision=data.expected_revision, tool="blender",
                                   tool_version=payload["image"], label=data.label, decision=data.decision,
                                   targets=[data.target], source_asset_ids=list(pins),
                                   parent_exchange_id=data.previous_exchange_id)
    with TemporaryDirectory(prefix="clicko-scene-blender-") as folder:
        root = Path(folder).resolve()
        with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as source:
            if sha256_file(source) != payload["checksum"]:
                raise ValueError("direction_material_changed")
            shutil.copyfile(source, root / "scene.blend")
        progress(10)
        reference = payload["image"]
        if reference.startswith("spool:"):
            runtime = get_settings()
            digest = reference.removeprefix("spool:")
            if runtime.studio_blender_runtime_digest != digest:
                raise ValueError("scene_exchange_blender_runtime_mismatch")
            output = blender_spool.render(root, runtime.studio_blender_spool, digest,
                                          settings, monotonic() + 900, cancelled)
        else:
            output = blender_runtime.render_local(root, reference, settings, monotonic() + 900, cancelled=cancelled)
        progress(92)
        result = scene_exchange.register(db, record, scene_id, request, "job:" + job.id, [output],
                                         source_record=asset, cancelled=cancelled)
    return {**result, "assetId": result["targets"][0]["assetId"]}
