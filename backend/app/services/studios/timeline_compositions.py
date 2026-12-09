
"""Resolve immutable scene clips and feed lossless windows to the timeline renderer."""

from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
import subprocess

from sqlalchemy import select

from ...domain.studios.layered_scene import LayeredScene
from ...domain.studios.timeline_transitions import active_transitions, window
from ...models import VideoDirectionRevision
from ...providers.studios import layered_scene_worker, timeline_ffmpeg
from . import layered_scenes, timeline_editor
from ..object_storage import sha256_file
from .media_storage import scoped_asset
from .video_direction import project_assets

PREFIX = "composition:"
FPS = 30


@dataclass(frozen=True)
class SceneSource:
    scene: LayeredScene
    checksums: dict


def is_composition(identifier):
    return isinstance(identifier, str) and identifier.startswith(PREFIX)


def source_frame(item):
    return round((item.source.start_microseconds if item.source else 0) * FPS / 1_000_000)


def resolve(db, record, contract):
    timeline = contract.composition.media_timeline
    sources = {}
    if not timeline:
        return sources
    bound_assets = None
    verified = set()
    for track in timeline.tracks:
        for item in getattr(track, "clips", ()):
            if not item.composition_revision_id:
                continue
            if track.kind not in {"video", "overlay"} or timeline.frame_rate.numerator != FPS * timeline.frame_rate.denominator:
                raise ValueError("timeline_composition_requires_30fps_video")
            if item.playback_rate != 1:
                raise ValueError("timeline_composition_retime_unsupported")
            if item.asset_id not in sources:
                row = db.scalar(select(VideoDirectionRevision).where(
                    VideoDirectionRevision.id == str(item.composition_revision_id),
                    VideoDirectionRevision.document_id == record.id,
                    VideoDirectionRevision.operation == layered_scenes.OPERATION,
                    VideoDirectionRevision.status == "succeeded",
                ))
                if not row:
                    raise ValueError("timeline_composition_revision_not_found")
                scene = LayeredScene.model_validate(row.input_snapshot["composition"])
                sources[item.asset_id] = SceneSource(scene, row.input_snapshot["sourceChecksums"])
            source = sources[item.asset_id]
            first = source_frame(item)
            length = item.timeline.duration_frames
            if item.source and (
                abs(round(first * 1_000_000 / FPS) - item.source.start_microseconds) > 1
                or round(length * 1_000_000 / FPS) > item.source.duration_microseconds + 1
            ):
                raise ValueError("timeline_composition_unaligned_source")
            if first + length > source.scene.duration_frames:
                raise ValueError("timeline_source_range_exceeded")
            if not source.checksums or item.asset_id in verified:
                continue
            verified.add(item.asset_id)
            if bound_assets is None:
                bound_assets = project_assets(db, record)
            for identifier, checksum in source.checksums.items():
                if identifier not in bound_assets:
                    raise ValueError("timeline_asset_not_in_project")
                asset = scoped_asset(db, record.workspace_id, identifier, checksum)
                timeline_editor.verify_assembly_usage(db, contract, asset)
    return sources


def asset_checksums(sources):
    return {asset: checksum for source in sources.values() for asset, checksum in source.checksums.items()}


def source_limits(sources):
    return {identifier: round(source.scene.duration_frames * 1_000_000 / FPS)
            for identifier, source in sources.items()}


@dataclass(frozen=True)
class SceneWindow:
    asset_id: str
    item_ids: tuple[str, ...]
    first: int
    last: int
    spec: dict
    assets: tuple
    fingerprint: str


def windows(timeline, sources, start, end, width, height):
    intervals = defaultdict(dict)

    def add(item, first, last):
        if item.asset_id not in sources or first >= last:
            return
        offset = source_frame(item) - item.timeline.start_frame
        bound = (first+offset, last+offset)
        clips = intervals[item.asset_id]
        previous = clips.get(item.id, bound)
        clips[item.id] = (min(bound[0], previous[0]), max(bound[1], previous[1]))

    for track in timeline.tracks:
        for item in getattr(track, "clips", ()):
            if item.enabled:
                add(item, max(start, item.timeline.start_frame),
                    min(end, item.timeline.start_frame+item.timeline.duration_frames))
    for transition, joined in active_transitions(timeline, start, end):
        first, last = window(joined, transition)
        if transition.kind == "dip_to_black":
            add(joined.left, first, joined.frame)
            add(joined.right, joined.frame, last)
        else:
            add(joined.left, first, last)
            add(joined.right, first, last)
    plans = []
    worker_checksum = timeline_editor.digest(layered_scenes.WORKER)
    font_checksums = {}

    def bake_plan(asset_id, first, last, items):
        source = sources[asset_id]
        spec, assets = layered_scenes.render_window(source.scene, first, last)
        weights = {layer["fontWeight"] for layer in spec["layers"] if layer["kind"] == "text"}
        for weight in sorted(weights - font_checksums.keys()):
            font_checksums[weight] = sha256_file(layered_scene_worker.font_path(weight == "bold"))
        signature = timeline_editor.digest({
            "worker": worker_checksum, "width": width, "height": height, "first": first, "last": last, "spec": spec,
            "sources": [(asset, source.checksums[asset]) for asset in assets],
            "fonts": {weight: font_checksums[weight] for weight in weights},
        })
        return SceneWindow(asset_id, tuple(items), first, last, spec, tuple(assets), signature)

    for identifier, clips in intervals.items():
        pending = None
        for first, last, item_id in sorted((a, b, key) for key, (a,b) in clips.items()):
            if pending and first <= pending[1]:
                pending = (pending[0], max(last, pending[1]), [*pending[2], item_id])
            else:
                if pending:
                    plans.append(bake_plan(identifier, *pending))
                pending = (first, last, [item_id])
        if pending:
            plans.append(bake_plan(identifier, *pending))
    return plans


def materialize(plan, destination, paths, width, height, cancelled):
    """Use RGB FFV1 between the trusted compositor and the final encoder."""
    if cancelled():
        raise InterruptedError("timeline_cancelled")
    spec = {**plan.spec, "layers": [
        {**layer, "sourcePath": str(paths[plan.assets[layer["sourceIndex"]]])}
        if "sourceIndex" in layer else layer for layer in plan.spec["layers"]
    ]}
    target = Path(destination)
    alpha = spec.get("transparent", False)
    args = [
        timeline_ffmpeg.tool("ffmpeg"), "-nostdin", "-v", "error", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgba" if alpha else "rgb24", "-s", f"{width}x{height}", "-r", str(FPS),
        "-i", "pipe:0", "-an", "-c:v", "ffv1", "-pix_fmt", "bgra" if alpha else "bgr0", "-threads", "2", str(target),
    ]
    with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)) as process:
        try:
            for frame in range(plan.first, plan.last):
                if cancelled():
                    raise InterruptedError("timeline_cancelled")
                process.stdin.write(layered_scene_worker.compose(spec, frame, width, height).tobytes())
            process.stdin.close()
            process.wait(timeout=30)
        except BrokenPipeError as exc:
            raise ValueError("timeline_composition_encoding_failed") from exc
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
        if process.returncode:
            raise ValueError("timeline_composition_encoding_failed")
    return target
