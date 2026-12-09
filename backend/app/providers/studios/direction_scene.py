"""Render generated program code in a dedicated Linux container."""

import os
import json
import re
import shutil
import subprocess
from hashlib import file_digest, sha256
from threading import Thread
from time import monotonic, sleep
from pathlib import Path
from uuid import uuid4

from pydantic import Field, FiniteFloat, StringConstraints, model_validator
from typing import Annotated, Literal

from ...domain.studios.contracts import StudioContract
from .assembly_ffmpeg import verify_video
from .timeline_ffmpeg import probe


MAX_WINDOW_FRAMES = 300
MAX_COMPOSITION_FRAMES = 18_000
WINDOW_PROTOCOL = "studio.scene-window.v1"
PARAMETERS_PATH = "/source/parameters.json"
ParameterName = Annotated[str, StringConstraints(min_length=1, max_length=80)]
ParameterText = Annotated[str, StringConstraints(max_length=512)]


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
    try:
        inspected = subprocess.run(
            ["docker", "image", "inspect", "--format", "{{.Id}}", image],
            capture_output=True, text=True, timeout=3, check=False,
        )
        available = inspected.returncode == 0 and inspected.stdout.strip() == image
    except (OSError, subprocess.TimeoutExpired):
        available = False
    return {
        "image": image, "packages": packages, "runtimes": ["node", "python"], "frameRate": 30,
        "format": "MP4 H.264", "maxFrames": MAX_WINDOW_FRAMES,
        "maxCompositionFrames": MAX_COMPOSITION_FRAMES,
        "windowProtocol": WINDOW_PROTOCOL,
        "windowEnvironment": ["SCENE_START_FRAME", "SCENE_FRAMES", "SCENE_TOTAL_FRAMES"],
        "parametersEnvironment": "SCENE_PARAMETERS",
        "outputPattern": "%06d.png",
        "outputStartFrame": 0,
        "available": available,
    }


class SceneProgram(StudioContract):
    runtime: Literal["node", "python"]
    code: str = Field(min_length=1, max_length=32000)
    width: Literal[480, 720, 854, 1080, 1920]
    height: Literal[480, 720, 854, 1080, 1920]
    frames: int = Field(ge=1, le=MAX_WINDOW_FRAMES)
    start_frame: int = Field(default=0, ge=0, lt=MAX_COMPOSITION_FRAMES)
    total_frames: int | None = Field(default=None, ge=1, le=MAX_COMPOSITION_FRAMES)
    packages: list[Literal["three", "gsap"]] = Field(default_factory=list, max_length=2)
    asset_ids: list[str] = Field(default_factory=list, max_length=4)
    parameters: dict[ParameterName, ParameterText | bool | int | FiniteFloat | None] = Field(
        default_factory=dict, max_length=32,
    )

    @property
    def composition_frames(self):
        return self.total_frames if self.total_frames is not None else self.frames

    @model_validator(mode="after")
    def validate_window(self):
        if self.start_frame + self.frames > self.composition_frames:
            raise ValueError("direction_scene_window_outside_composition")
        return self


def json_bytes(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def manifest_for(program, image, checksums):
    """An ordered set of sources and an immutable renderer identify one composition."""
    sources = [{"assetId": key, "checksumSha256": checksums[key]} for key in program.asset_ids]
    composition = {
        "schemaVersion": WINDOW_PROTOCOL,
        "image": image,
        "runtime": program.runtime,
        "packages": sorted(set(program.packages)),
        "codeSha256": sha256(program.code.encode("utf-8")).hexdigest(),
        "parametersSha256": sha256(json_bytes(program.parameters)).hexdigest(),
        "sources": sources,
        "width": program.width,
        "height": program.height,
        "frameRate": 30,
        "totalFrames": program.composition_frames,
    }
    composition_id = sha256(json_bytes(composition)).hexdigest()
    window_id = sha256(f"{composition_id}:{program.start_frame}:{program.frames}".encode()).hexdigest()
    return {
        **composition,
        "compositionFingerprint": composition_id, "windowFingerprint": window_id,
        "startFrame": program.start_frame, "frames": program.frames,
    }


def image_id():
    configured = os.getenv("CLICKO_DIRECTION_RENDER_IMAGE", "")
    return configured if re.fullmatch(r"sha256:[a-f0-9]{64}", configured) else None


def render_program(program, directory, assets=(), cancelled=lambda: False, *, manifest=None):
    image = image_id()
    if not image:
        raise ValueError("direction_scene_runtime_unavailable")
    if manifest and manifest["image"] != image:
        raise ValueError("direction_scene_runtime_changed")
    if manifest and len(assets) != len(manifest["sources"]):
        raise ValueError("direction_scene_material_not_in_project")
    directory = Path(directory).resolve()
    source = directory / "source"
    source.mkdir()
    (source / "scene").write_bytes(program.code.encode("utf-8"))
    (source / "parameters.json").write_bytes(json_bytes(program.parameters))
    for index, asset in enumerate(assets):
        target = source / f"material-{index}"
        shutil.copyfile(asset, target)
        if manifest:
            with target.open("rb") as staged:
                if file_digest(staged, "sha256").hexdigest() != manifest["sources"][index]["checksumSha256"]:
                    raise ValueError("direction_material_changed")
    return render_container(image, source, (program.runtime, str(program.width), str(program.height),
                                          str(program.frames), *program.packages),
                            program.frames, program.width, program.height, cancelled,
                            scene_clock=(program.start_frame, program.composition_frames))


def container_runtime():
    """Optional OCI runtime for scene containers, such as runsc (gVisor) for kernel isolation."""
    configured = os.getenv("CLICKO_DIRECTION_CONTAINER_RUNTIME", "")
    return configured if re.fullmatch(r"[a-z][a-z0-9_.-]{0,31}", configured) else None


def render_container(image, source, arguments, frames, width, height, cancelled, *, scene_clock=None):
    if "," in str(source):
        raise ValueError("direction_scene_invalid_staging_path")
    directory = source.parent
    output = directory / "scene.mp4"
    name = f"clicko-direction-{uuid4().hex}"
    runtime = container_runtime()
    clock = [] if scene_clock is None else [
        f"--env=SCENE_START_FRAME={scene_clock[0]}",
        f"--env=SCENE_TOTAL_FRAMES={scene_clock[1]}",
        f"--env=SCENE_PARAMETERS={PARAMETERS_PATH}",
    ]
    args = [
        "docker", "run", *([f"--runtime={runtime}"] if runtime else []),
        "--rm", "--pull=never", "--name", name, "--network=none", "--log-driver=none",
        "--read-only", "--user", "65534:65534", "--cap-drop=ALL",
        "--security-opt=no-new-privileges", "--pids-limit=384", "--cpus=2",
        "--memory=1024m", "--memory-swap=1024m", "--shm-size=128m",
        "--tmpfs", "/work:rw,exec,size=384m,mode=1777", "--tmpfs", "/tmp:rw,noexec,size=96m,mode=1777",
        "--mount", f"type=bind,src={source},dst=/source,readonly",
        *clock, image, *arguments,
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
