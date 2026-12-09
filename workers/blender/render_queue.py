"""Render immutable .blend files received through a private volume."""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time

ROOT = Path(os.environ.get("CLICKO_BLENDER_SPOOL", "/exchange"))
IMAGE = os.environ.get("CLICKO_BLENDER_RUNTIME_DIGEST", "")
ENTRY = Path(__file__).with_name("blender_render_entry.py")


def write_json(target, data):
    tmp = target.with_suffix(".tmp")
    tmp.write_text(json.dumps(data), encoding="utf-8")
    tmp.replace(target)


def heartbeat():
    write_json(ROOT / "renderer.json", {"image": IMAGE})


def render(job, deadline):
    with tempfile.TemporaryDirectory(prefix="clicko-blender-") as folder:
        work = Path(folder)
        shutil.copyfile(job / "scene.blend", work / "scene.blend")
        shutil.copyfile(job / "render.json", work / "render.json")
        (work / "frames").mkdir()
        with (work / "blender.log").open("wb") as log, subprocess.Popen([
            "/usr/bin/blender", "--background", "--disable-autoexec", "--python-exit-code", "12",
            str(work / "scene.blend"), "--python", str(ENTRY), "--", str(work),
        ], cwd=work, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT) as process:
            write_json(job / "started.json", {"at": time.time()})
            while process.poll() is None:
                heartbeat()
                if (job / "cancel").exists() or time.time() >= deadline:
                    process.kill()
                    process.wait()
                    return "cancelled" if (job / "cancel").exists() else "timeout"
                time.sleep(.25)
            if process.returncode:
                return "render_failed"
        if (job / "cancel").exists():
            return "cancelled"
        if not any((work / "frames").glob("*.png")):
            return "render_failed"
        frames = job / "frames"
        if frames.is_dir():
            shutil.rmtree(frames)
        frames.mkdir()
        for frame in (work / "frames").glob("*.png"):
            if (job / "cancel").exists() or time.time() >= deadline:
                return "cancelled" if (job / "cancel").exists() else "timeout"
            if frame.is_symlink():
                return "render_failed"
            shutil.copyfile(frame, frames / frame.name)
            heartbeat()
        return "succeeded"


def scan():
    for job in sorted(ROOT.iterdir()):
        if not re.fullmatch(r"[a-f0-9]{32}(?:\.staging)?", job.name) or job.is_symlink() or not job.is_dir():
            continue
        if job.name.endswith(".staging"):
            if time.time() - job.stat().st_mtime > 1800:
                shutil.rmtree(job, ignore_errors=True)
            continue
        try:
            request = json.loads((job / "request.json").read_text(encoding="utf-8"))
            deadline = float(request["expires"])
            result = job / "result.json"
            if result.exists():
                if time.time() - result.stat().st_mtime > 1800:
                    shutil.rmtree(job, ignore_errors=True)
                continue
            if request["image"] != IMAGE:
                status = "runtime_mismatch"
            elif (job / "cancel").exists():
                status = "cancelled"
            elif time.time() >= deadline:
                status = "timeout"
            else:
                status = render(job, min(time.time() + 900, deadline))
            write_json(result, {"status": status})
        except (KeyError, ValueError, OSError) as error:
            print(f"Render {job.name}: {type(error).__name__}", flush=True)
            if job.is_dir():
                write_json(job / "result.json", {"status": "render_failed"})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    if not re.fullmatch(r"sha256:[a-f0-9]{64}", IMAGE) or not ROOT.is_dir():
        raise SystemExit("Configure o volume e o digest do Blender.")
    if parser.parse_args().check:
        ready = ROOT / "renderer.json"
        if not ready.is_file() or time.time() - ready.stat().st_mtime > 15:
            raise SystemExit(1)
        return
    while True:
        heartbeat()
        scan()
        time.sleep(.25)


if __name__ == "__main__":
    main()
