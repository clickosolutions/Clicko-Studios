"""Render generated program code in a dedicated Linux container."""

import os
import json
import re
import shutil
import subprocess
from threading import Thread
from time import monotonic, sleep
from pathlib import Path
from uuid import uuid4

from pydantic import Field
from typing import Literal

from ...domain.studios.contracts import StudioContract
from .assembly_ffmpeg import verify_video
from .timeline_ffmpeg import probe


def runtime_inventory():
    image = image_id()
    if not image:
        return None
    lockfile = Path(__file__).resolve().parents[4] / "workers" / "direction-render" / "package-lock.json"
    packages = {"three": None, "gsap": None, "playwright-core": None}
    if lockfile.is_file():
        for name, entry in json.loads(lockfile.read_text(encoding="utf-8"))["packages"].items():
            package = name.removeprefix("node_modules/")
            if package in packages:
                packages[package] = entry["version"]
    return {"image": image, "packages": packages, "runtimes": ["node", "python"], "frameRate": 30,
            "format": "MP4 H.264", "maxFrames": 300}


class SceneProgram(StudioContract):
    runtime: Literal["node", "python"]
    code: str = Field(min_length=1, max_length=32000)
    width: Literal[480, 720, 854, 1080, 1920]
    height: Literal[480, 720, 854, 1080, 1920]
    frames: int = Field(ge=1, le=300)
    packages: list[Literal["three", "gsap"]] = Field(default_factory=list, max_length=2)
    asset_ids: list[str] = Field(default_factory=list, max_length=4)


def image_id():
    configured = os.getenv("CLICKO_DIRECTION_RENDER_IMAGE", "")
    return configured if re.fullmatch(r"sha256:[a-f0-9]{64}", configured) else None


def render_program(program, directory, assets=(), cancelled=lambda: False):
    image = image_id()
    if not image:
        raise ValueError("direction_scene_runtime_unavailable")
    directory = Path(directory).resolve()
    source = directory / "source"
    source.mkdir()
    (source / "scene").write_text(program.code, encoding="utf-8")
    for index, asset in enumerate(assets):
        shutil.copyfile(asset, source / f"material-{index}")
    return render_container(image, source, (program.runtime, str(program.width), str(program.height),
                                          str(program.frames), *program.packages),
                            program.frames, program.width, program.height, cancelled)


def container_runtime():
    """Optional OCI runtime for scene containers, such as runsc (gVisor) for kernel isolation."""
    configured = os.getenv("CLICKO_DIRECTION_CONTAINER_RUNTIME", "")
    return configured if re.fullmatch(r"[a-z][a-z0-9_.-]{0,31}", configured) else None


def render_container(image, source, arguments, frames, width, height, cancelled):
    if "," in str(source):
        raise ValueError("direction_scene_invalid_staging_path")
    directory = source.parent
    output = directory / "scene.mp4"
    name = f"clicko-direction-{uuid4().hex}"
    runtime = container_runtime()
    args = [
        "docker", "run", *([f"--runtime={runtime}"] if runtime else []),
        "--rm", "--pull=never", "--name", name, "--network=none", "--log-driver=none",
        "--read-only", "--user", "65534:65534", "--cap-drop=ALL",
        "--security-opt=no-new-privileges", "--pids-limit=384", "--cpus=2",
        "--memory=1024m", "--memory-swap=1024m", "--shm-size=128m",
        "--tmpfs", "/work:rw,exec,size=384m,mode=1777", "--tmpfs", "/tmp:rw,noexec,size=96m,mode=1777",
        "--mount", f"type=bind,src={source},dst=/source,readonly",
        image, *arguments,
    ]
    exceeded = []

    def write_output(stream):
        with output.open("wb") as handle:
            while chunk := stream.read(64 * 1024):
                if handle.tell() + len(chunk) > 128 * 1024**2:
                    exceeded.append(True)
                    return
                handle.write(chunk)

    try:
        with subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as process:
            writer = Thread(target=write_output, args=(process.stdout,), daemon=True)
            writer.start()
            deadline = monotonic() + 120
            try:
                while process.poll() is None:
                    if cancelled():
                        raise InterruptedError
                    if exceeded or monotonic() > deadline:
                        raise ValueError("direction_scene_resource_limit")
                    sleep(0.25)
            finally:
                if process.poll() is None:
                    process.kill()
                writer.join()
            return_code = process.returncode
    except InterruptedError:
        raise
    except OSError as error:
        raise ValueError("direction_scene_timeout_or_unavailable") from error
    finally:
        try:
            subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=10)
        except (OSError, subprocess.TimeoutExpired):
            pass
    if return_code or exceeded or not 0 < output.stat().st_size < 128 * 1024**2:
        raise ValueError("direction_scene_render_failed")
    verify_video(output, frames, cancelled)
    video = next(stream for stream in probe(output)["streams"] if stream["codec_type"] == "video")
    if (video["width"], video["height"]) != (width, height):
        raise ValueError("direction_scene_dimensions_mismatch")
    return output
