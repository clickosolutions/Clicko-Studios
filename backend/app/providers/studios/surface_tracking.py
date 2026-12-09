"""Extract a bounded chroma surface and a separate, time-aligned matte."""

from importlib.util import find_spec
import json
from pathlib import Path
import subprocess
import sys

from ...config import get_settings
from ...domain.studios.layered_scene import SurfaceKey, valid_surface_segment
from . import timeline_ffmpeg as ff
from .ffmpeg_utility import FFmpegUtility

RATE = 30


def available():
    return find_spec("cv2") is not None and find_spec("numpy") is not None and ff.capability()["available"]


def prepare(path, directory, request, canvas_width, canvas_height):
    """Decode a 30 fps window in the composition's aspect, then separate the tracked matte."""
    probe = ff.probe(path)
    clip = next((s for s in probe["streams"] if s["codec_type"] == "video"), None)
    if clip is None or clip["width"]*clip["height"] > 3840*2160:
        raise ValueError("scene_surface_video_unsupported")
    # Size the analysis raster as the editor sizes a draft preview.
    width, height = ff.preview_dimensions(canvas_width, canvas_height)
    utility = FFmpegUtility(ff.tool("ffmpeg"), min(45, get_settings().ffmpeg_timeout_seconds))
    raw, alpha_path = directory/"surface.rgb", directory/"surface.gray"
    duration = request.duration_frames
    utility._run([
        "-nostdin", "-v", "error", "-y", "-ss", ff.num(request.start_frame/RATE), "-threads", "1",
        "-protocol_whitelist", "file,pipe", "-i", str(path), "-an",
        "-vf", f"fps={RATE},scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2,"
                f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1",
        "-frames:v", str(duration), "-pix_fmt", "rgb24", "-threads", "1", "-f", "rawvideo", str(raw),
    ], directory, lambda: False)
    if raw.stat().st_size != width*height*3*duration:
        raise ValueError("scene_surface_source_outside_range")
    (directory/"request.json").write_text(json.dumps({
        "width": width, "height": height, "parameters": request.model_dump(mode="json"),
    }), encoding="utf-8")
    # Keep the native imports outside the API. On Windows their first load can
    # block the editor process when its launcher owns the input pipe.
    try:
        subprocess.run(
            [sys.executable, "-I", str(Path(__file__).with_name("surface_tracking_runtime.py")), str(directory)],
            stdin=subprocess.DEVNULL, capture_output=True, timeout=30,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), check=True,
        )
    except subprocess.TimeoutExpired as error:
        raise TimeoutError("scene_surface_timeout") from error
    except (OSError, subprocess.CalledProcessError) as error:
        raise ValueError("scene_surface_runtime_unavailable") from error
    measured = json.loads((directory/"observations.json").read_text(encoding="utf-8"))
    if "error" in measured:
        raise ValueError(measured["error"])
    poses = [SurfaceKey(frame=i, corners=points) for i, points in enumerate(measured["corners"])]
    if not all(valid_surface_segment(a.corners, b.corners) for a, b in zip(poses, poses[1:])):
        raise ValueError("scene_surface_chroma_unstable")
    target = directory/"surface-matte.mp4"
    caps = ff.capability()
    encoder = caps.get("detailEncoder", caps["encoder"])
    utility._run([
        "-nostdin", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{width}x{height}",
        "-r", str(RATE), "-i", str(alpha_path), "-an", "-frames:v", str(duration), "-threads", "1",
        "-c:v", encoder,
        *(["-crf", "0", "-preset", "fast"] if encoder == "libx264" else ["-b:v", "10M"]),
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(target),
    ], directory, lambda: False)
    return target, [pose.model_dump(mode="json", by_alias=True) for pose in poses], (width, height)
