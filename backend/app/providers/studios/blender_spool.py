"""File transport to a Blender renderer with no database or network access."""

import json
from pathlib import Path
import shutil
import time
from uuid import uuid4

from . import blender_runtime

READY_MAX_AGE = 15
MAX_SOURCE_BYTES = 100 * 1024**2


def available(root, digest):
    if not root or not digest:
        return False
    try:
        ready = Path(root) / "renderer.json"
        return (0 <= time.time() - ready.stat().st_mtime <= READY_MAX_AGE
                and json.loads(ready.read_text(encoding="utf-8"))["image"] == digest)
    except (OSError, ValueError, KeyError):
        return False


def render(root, path, image, settings, deadline, cancelled):
    if not available(path, image):
        raise ValueError("scene_exchange_blender_runtime_unavailable")
    queue = Path(path).resolve(strict=True)
    token = uuid4().hex
    waiting, job = queue / (token + ".staging"), queue / token
    result = job / "result.json"
    source = root / "scene.blend"
    if source.stat().st_size > MAX_SOURCE_BYTES:
        raise ValueError("scene_exchange_blender_source_too_large")
    waiting.mkdir()
    try:
        shutil.copyfile(source, waiting / "scene.blend")
        (waiting / "render.json").write_text(json.dumps(settings), encoding="utf-8")
        (waiting / "request.json").write_text(json.dumps({
            "image": image, "expires": time.time() + max(1, deadline - time.monotonic()),
        }), encoding="utf-8")
        waiting.rename(job)
        while not result.is_file():
            stopped = cancelled()
            if stopped or time.monotonic() >= deadline or not available(queue, image):
                (job / "cancel").touch()
                until = time.monotonic() + 3
                while not result.is_file() and time.monotonic() < until:
                    time.sleep(.1)
                if stopped:
                    raise InterruptedError("scene_exchange_cancelled")
                if not available(queue, image):
                    raise ValueError("scene_exchange_blender_runtime_unavailable")
                raise ValueError("scene_exchange_blender_timeout")
            time.sleep(.2)
        status = json.loads(result.read_text(encoding="utf-8"))["status"]
        if status == "cancelled":
            raise InterruptedError("scene_exchange_cancelled")
        if status != "succeeded":
            raise ValueError("scene_exchange_blender_" + status)
        return blender_runtime.encode_frames(root, job / "frames", settings, deadline, cancelled)
    finally:
        if result.is_file():
            shutil.rmtree(job)
        if waiting.is_dir():
            shutil.rmtree(waiting)
