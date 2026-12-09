"""Offline Blender execution shared by the timeline and older clients."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
from uuid import uuid4

from .media_runtime import resolve_tool, wait_for_media_process


SCENE_ENTRY = """
import bpy, pathlib
bpy.ops.wm.read_factory_settings(use_empty=True) if not bpy.data.filepath else None
exec(compile(pathlib.Path('/job/create.py').read_bytes(), 'clicko_scene.py', 'exec'),
     {'__name__': '__main__'})
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath='/job/scene.blend', compress=False)
"""
RENDER_ENTRY = Path(__file__).with_name("blender_render_entry.py")


def configured_image():
    return os.getenv("CLICKO_BLENDER_IMAGE", "clicko-blender:local")


def availability():
    try:
        result = subprocess.run(["docker", "image", "inspect", "--format", "{{.Id}}", configured_image()],
                                stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=12, check=True)
    except (OSError, subprocess.SubprocessError):
        return None
    digest = result.stdout.strip()
    return digest if digest.startswith("sha256:") else None


def run_blender(root, image, entry, deadline, *, source=None, cancelled=lambda: False):
    name = f"clicko-blender-{uuid4().hex}"
    command = [
        "docker", "run", "--rm", "--pull=never", "--name", name,
        "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
        "--memory=1800m", "--cpus=2", "--pids-limit=160", "--user=65534:65534",
        "--tmpfs=/tmp:rw,nosuid,size=256m", "--mount", f"type=bind,source={root},target=/job",
        "--workdir=/job", image, "-b", "--disable-autoexec", "--python-exit-code", "12",
    ]
    if source:
        command.append("/job/" + source)
    command.extend(["-P", "/job/" + entry])
    if os.name != "nt":
        # The mounted workspace belongs to the host worker. Use the same
        # unprivileged numeric user when the worker itself is unprivileged.
        if os.getuid() != 0:
            command[command.index("--user=65534:65534")] = f"--user={os.getuid()}:{os.getgid()}"
        else:
            root.chmod(0o777)
    try:
        with tempfile.TemporaryFile() as log:
            with subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT) as process:
                wait_for_media_process(process, cancelled, min(900, max(1, deadline - time.monotonic())))
            if process.returncode:
                log.seek(max(0, log.seek(0, 2) - 2400))
                detail = log.read().decode("utf-8", errors="replace").strip()
                raise ValueError("craft_blender_failed: " + detail)
    except (subprocess.TimeoutExpired, InterruptedError) as error:
        subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=15, check=False)
        if isinstance(error, InterruptedError):
            raise
        raise ValueError("craft_blender_timeout") from error


def build_local(root, script, image, deadline, *, base=None):
    """Author an editable scene without loading an EffectCraft project."""
    (root / "create.py").write_text(script, encoding="utf8")
    (root / "build.py").write_text(SCENE_ENTRY, encoding="utf8")
    run_blender(root, image, "build.py", deadline, source=base)
    path = root / "scene.blend"
    if path.is_symlink() or not path.is_file() or not 12 < path.stat().st_size <= 100 * 1024 * 1024:
        raise ValueError("craft_blender_scene_output_invalid")
    with path.open("rb") as opened:
        if opened.read(7) != b"BLENDER":
            raise ValueError("craft_blender_scene_output_invalid")
    return path


def render_local(root, image, settings, deadline, *, cancelled=lambda: False):
    """Render the scene in this folder and return a standalone media file."""
    frames = root / "frames"
    frames.mkdir(exist_ok=True)
    if os.name != "nt" and os.getuid() == 0:
        frames.chmod(0o777)
    (root / "render.json").write_text(json.dumps(settings), encoding="utf8")
    (root / "render.py").write_bytes(RENDER_ENTRY.read_bytes())
    run_blender(root, image, "render.py", deadline, source="scene.blend", cancelled=cancelled)
    return encode_frames(root, frames, settings, deadline, cancelled)


def encode_frames(root, frames, settings, deadline, cancelled):
    from PIL import Image

    for frame in range(settings["startFrame"], settings["endFrame"] + 1):
        path = frames / f"{frame:06d}.png"
        if path.is_symlink() or not path.is_file():
            raise ValueError("craft_blender_frame_missing")
        with Image.open(path) as picture:
            if (picture.size != (settings["width"], settings["height"])
                    or settings["alpha"] and picture.mode != "RGBA"):
                raise ValueError("craft_blender_frame_invalid")
            picture.verify()
    alpha = settings["alpha"]
    path = root / ("shot.webm" if alpha else "shot.mp4")
    try:
        with subprocess.Popen(
            [resolve_tool("ffmpeg"), "-nostdin", "-v", "error", "-y", "-framerate",
             f"{settings['fps']}/{settings.get('fpsBase', 1)}", "-start_number",
             str(settings["startFrame"]), "-i", str(frames / "%06d.png"),
             "-frames:v", str(settings["endFrame"] - settings["startFrame"] + 1), "-an",
             *(["-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0"] if alpha else
               ["-c:v", "libx264", "-pix_fmt", "yuv420p"]), "-threads", "2", str(path)],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
        ) as process:
            wait_for_media_process(process, cancelled, min(180, max(1, deadline - time.monotonic())))
            if process.returncode:
                raise ValueError("craft_blender_encode_failed")
    except (OSError, subprocess.SubprocessError) as error:
        raise ValueError("craft_blender_encode_failed") from error
    return path
