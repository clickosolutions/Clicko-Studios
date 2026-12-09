"""Verify the Blender file transport through API, PostgreSQL, Redis and S3 in an isolated lab."""

import argparse
from contextlib import ExitStack
from datetime import UTC, datetime, timedelta
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import time
from uuid import uuid4

import jwt
import requests

from assembly_queue import ROOT, check_until, docker, draft, production_services


def run(image, renderer, scene, media, output):
    output.mkdir(parents=True, exist_ok=True)
    prefix = "clicko-blender-qa-" + uuid4().hex[:10]
    network, volume, redis, worker, api, sidecar = (prefix + "-" + key for key in
                                                    ("net", "exchange", "redis", "worker", "api", "renderer"))
    secret = uuid4().hex + uuid4().hex
    image_id = docker("image", "inspect", image, "--format", "{{.Id}}")
    renderer_id = docker("image", "inspect", renderer, "--format", "{{.Id}}")
    strict = ["--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges"]

    def cleanup_service(name):
        try:
            (output / (name.rsplit("-", 1)[-1] + ".log")).write_text(
                docker("logs", "--tail", "80", name), encoding="utf-8",
            )
        finally:
            docker("rm", "-f", name)

    with ExitStack() as cleanup:
        docker("network", "create", "--internal", network)
        cleanup.callback(docker, "network", "rm", network)
        docker("volume", "create", volume)
        cleanup.callback(docker, "volume", "rm", volume)
        docker("run", "-d", "--name", redis, "--network", network, "redis:8.2.1-alpine",
               "redis-server", "--save", "", "--appendonly", "no")
        cleanup.callback(cleanup_service, redis)
        docker("run", "-d", "--name", sidecar, "--network", "none", *strict,
               "--memory", "3g", "--cpus", "2", "--pids-limit", "160",
               "--tmpfs", "/tmp:rw,nosuid,nodev,size=1900m,mode=1777",
               "-e", f"CLICKO_BLENDER_RUNTIME_DIGEST={renderer_id}", "-v", f"{volume}:/exchange", renderer_id)
        cleanup.callback(cleanup_service, sidecar)
        env = production_services(prefix, network, secret, image_id, cleanup)
        env.update({
            "REDIS_URL": f"redis://{redis}:6379/0", "CELERY_TASK_ALWAYS_EAGER": "false",
            "STUDIO_ISOLATED_QUEUES_ENABLED": "true", "STUDIO_WORKER_IMAGE_DIGEST": image_id,
            "CLICKO_STUDIOS_BRIDGE_SECRET": secret, "STUDIO_BLENDER_SPOOL": "/exchange",
            "STUDIO_BLENDER_RUNTIME_DIGEST": renderer_id,
        })
        common = [*strict, "--tmpfs", "/tmp/clicko-media:rw,mode=1777,size=4g",
                  "--mount", f"type=bind,source={ROOT / 'backend/app'},target=/opt/clicko/backend/app,readonly"]
        for key, val in env.items():
            common.extend(["-e", f"{key}={val}"])
        docker("run", "-d", "--name", worker, "--network", network, *common, "-v", f"{volume}:/exchange",
               "--mount", f"type=bind,source={ROOT / 'workers/media-cpu/blender.manifest.json'},"
               "target=/opt/clicko/blender-worker-manifest.json,readonly",
               "-e", "STUDIO_WORKER_MANIFEST_PATH=/opt/clicko/blender-worker-manifest.json",
               image_id, "celery", "-A", "app.celery_app:celery_app", "worker", "--loglevel=INFO",
               "--queues=studio.media.blender", "--concurrency=1", "--prefetch-multiplier=1")
        cleanup.callback(cleanup_service, worker)
        docker("run", "-d", "--name", api, "--network", "bridge", "-p", "127.0.0.1::8000", "--no-healthcheck",
               *common, "-v", f"{volume}:/exchange:ro", "-e", "STUDIO_WORKER_MANIFEST_PATH=",
               "-e", "STUDIO_WORKER_CAPABILITY=", image_id, "python", "-m", "uvicorn",
               "app.studio_app:app", "--host", "0.0.0.0")
        cleanup.callback(cleanup_service, api)
        docker("network", "connect", network, api)
        check_until(lambda: docker("inspect", sidecar, "--format", "{{.State.Health.Status}}"),
                    lambda status: status == "healthy")
        check_until(lambda: docker("logs", "--tail", "35", worker), lambda value: "ready." in value)
        origin = "http://127.0.0.1:" + docker("port", api, "8000/tcp").rsplit(":", 1)[1]

        def call(method, path, expected=200, key=None, **kwargs):
            now = datetime.now(UTC) - timedelta(seconds=1)
            token = jwt.encode({
                "iss": "clicko-governance", "aud": "clicko-studios", "type": "studio_bridge",
                "sub": "qa-owner", "workspaceId": "qa-blender", "clientId": "queue", "module": "create-video",
                "name": "QA Clicko", "workspaceName": "QA Clicko", "role": "Owner",
                "allowedModules": ["create-video"], "iat": now, "exp": now + timedelta(seconds=50),
            }, secret, algorithm="HS256")
            response = requests.request(method, origin + "/api/v1" + path, timeout=20, headers={
                "Authorization": "Bearer " + token, "Idempotency-Key": key or uuid4().hex,
            }, **kwargs)
            assert response.status_code == expected, (path, response.status_code, response.text[:600])
            return response

        def ready():
            try:
                return call("GET", "/studios/v1/bridge/session").json()["workspace"]["id"]
            except (requests.RequestException, AssertionError):
                return None

        workspace = check_until(ready, bool)
        payload = draft(workspace)
        payload["composition"]["narrative"] = {"editingMode": "motion", "assemblyEngine": "moneyprinterturbo"}
        payload["composition"]["pages"][0].update(width=540, height=960)
        doc = call("POST", "/studios/v1/documents", 201, json=payload).json()
        root = f"/studios/v1/video/documents/{doc['documentId']}"
        with media.open("rb") as source:
            asset = call("POST", root + "/assembly-materials/attach", 201,
                         data={"title": "Tomada de acervo"},
                         files={"file": (media.name, source, "video/mp4")}).json()["asset"]["id"]
        revision = call("GET", root + "/timeline").json()["revision"]
        timeline = {"durationFrames": 30, "tracks": [{"kind": "video", "id": "camera", "clips": [
            {"id": "alvo", "assetId": asset, "timeline": {"startFrame": 0, "durationFrames": 12},
             "transform": {"originalAudioEnabled": False}},
        ]}]}
        revision = call("PUT", root + "/timeline", json={"expectedRevision": revision, "timeline": timeline}).json()["revision"]
        card = str(uuid4())
        revision = call("PUT", root + "/direction/scene-cards", json={
            "expectedRevision": revision, "card": {"id": card, "title": "Prova de fila", "timelineItemIds": ["alvo"]},
        }).json()["revision"]
        exchange = root + f"/direction/scene-cards/{card}/exchange"
        tools = call("GET", exchange + "/brief", params={"revision": revision}).json()["tools"]
        assert tools["blender"] == "isolated_queue", tools
        with scene.open("rb") as source:
            registered = call("POST", exchange, 201, data={"manifest": json.dumps({
                "expectedRevision": revision, "tool": "blender", "label": "Cena técnica empacotada",
                "sourceAssetIds": [asset],
            })}, files={"source": (scene.name, source, "application/octet-stream")}).json()

        def status(job):
            return call("GET", "/studios/v1/jobs/" + job).json()

        def request(frames, key):
            return call("POST", exchange + "/blender", 202, key=key, json={
                "expectedRevision": revision, "previousExchangeId": registered["exchangeId"],
                "label": "Retorno da fila", "target": {"trackId": "camera", "itemId": "alvo", "alpha": True},
                "renderFrames": frames, "samples": 1,
            }).json()

        first = request(12, "blender-lab-render-12")
        assert request(12, "blender-lab-render-12")["id"] == first["id"]
        job = check_until(lambda: status(first["id"]), lambda item: item["status"] in ("succeeded", "failed"), 120)
        assert job["status"] == "succeeded", job
        result = job["result"]
        assert result["costUsd"] == 0 and result["toolVersion"] == "spool:" + renderer_id
        target = output / "retorno-blender.webm"
        asset_id = result["assetId"]
        # The signed object URL is reachable only inside the lab network.
        with call("GET", "/assets/" + asset_id + "/content", 307, allow_redirects=False) as response:
            downloaded = subprocess.run(["docker", "exec", api, "python", "-c",
                "import sys,urllib.request; sys.stdout.buffer.write(urllib.request.urlopen(sys.argv[1],timeout=15).read())",
                response.headers["Location"]], capture_output=True, check=True, timeout=30).stdout
            target.write_bytes(downloaded)
        blob = next(entry for entry in result["media"] if entry["assetId"] == asset_id)
        assert sha256(target.read_bytes()).hexdigest() == blob["checksumSha256"]
        count = subprocess.check_output(["ffprobe", "-v", "error", "-count_frames", "-show_entries",
            "stream=nb_read_frames:stream_tags=alpha_mode", "-of", "json", str(target)], timeout=30)
        stream = json.loads(count)["streams"][0]
        tags = {key.lower(): value for key, value in stream["tags"].items()}
        assert tags["alpha_mode"] == "1" and int(stream["nb_read_frames"]) == 12, stream
        alpha = subprocess.check_output(["ffmpeg", "-v", "error", "-c:v", "libvpx-vp9", "-i", str(target),
                                         "-vf", "alphaextract", "-frames:v", "1", "-f", "rawvideo", "-"], timeout=30)
        assert min(alpha) == 0 and max(alpha) == 255

        cancelled_id = request(180, "blender-lab-cancel-180")["id"]
        check_until(lambda: status(cancelled_id), lambda item: item["status"] == "running" and item["progress"] >= 10)
        check_until(lambda: docker("exec", sidecar, "/usr/bin/python3", "-c",
                    "from pathlib import Path; print(any(Path('/exchange').glob('*/started.json')))"),
                    lambda active: active == "True", timeout=15)
        start = time.monotonic()
        call("POST", "/studios/v1/jobs/" + cancelled_id + "/cancel", json={"reason": "Prova de cancelamento"})
        stopped = check_until(lambda: status(cancelled_id),
                              lambda item: item["status"] in ("cancelled", "failed", "succeeded"), 30)
        assert stopped["status"] == "cancelled" and not (stopped.get("result") or {}).get("assetId"), stopped
        elapsed = round(time.monotonic() - start, 3)
        artifacts = call("GET", exchange).json()["items"]
        assert len([item for item in artifacts if item["state"] == "ready"]) == 1
        environment = json.loads(docker("inspect", sidecar, "--format", "{{json .Config.Env}}"))
        assert not any(var.startswith(("DATABASE_URL=", "REDIS_URL=", "OBJECT_STORAGE_SECRET_KEY=")) for var in environment)
        assert docker("inspect", sidecar, "--format", "{{.HostConfig.NetworkMode}}") == "none"
        report = {
            "services": ["PostgreSQL", "Redis", "S3 (SeaweedFS)"], "rendererImage": renderer_id,
            "workerImage": image_id, "queue": job["queueName"], "workerExecution": job["workerExecutionContext"],
            "sameJobOnRetry": True, "frames": 12, "alpha": True, "sourceRegistered": True, "externalCostUsd": 0,
            "rendererNetwork": "none", "cancelSeconds": elapsed, "cancelledRenderAsset": None, "publishedReturns": 1,
        }
        assert report["workerExecution"]["mode"] == "isolated" and report["workerExecution"]["attested"]
        (output / "fila-blender.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(json.dumps(report, indent=2), flush=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("scene", type=Path)
    cli.add_argument("media", type=Path)
    cli.add_argument("output", type=Path)
    cli.add_argument("--image", default="clicko-media-cpu:stage6-candidate")
    cli.add_argument("--renderer", default="clicko-blender-renderer:queue")
    args = cli.parse_args()
    run(args.image, args.renderer, args.scene, args.media, args.output)
