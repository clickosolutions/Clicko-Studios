"""Programmable continuity tests use a fake worker and no playable media."""

from hashlib import sha256
from pathlib import Path
from subprocess import CompletedProcess

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.database import SessionLocal
from app.models import LibraryAsset
from app.providers.studios import direction_scene
from app.services.object_storage import get_object_storage
from app.studio_app import app
from test_video_direction import project, submit
from test_video_timeline_real import setup

IMAGE = "sha256:" + "a" * 64
UPGRADED_IMAGE = "sha256:" + "b" * 64


def program(**changes):
    return direction_scene.SceneProgram.model_validate({
        "runtime": "node", "code": "export {};", "width": 480, "height": 480, "frames": 120,
        **changes,
    })


def test_adjacent_windows_share_composition_and_pin_their_sources():
    legacy = program()
    assert (legacy.start_frame, legacy.composition_frames) == (0, 120)
    with pytest.raises(ValidationError, match="direction_scene_window_outside_composition"):
        program(startFrame=1)
    with pytest.raises(ValidationError):
        program(frames=301)
    with pytest.raises(ValidationError, match="direction_scene_window_outside_composition"):
        program(startFrame=150, totalFrames=240)

    sources = ["one", "two"]
    checksums = {"one": "1" * 64, "two": "2" * 64}
    first = direction_scene.manifest_for(program(totalFrames=240, assetIds=sources), IMAGE, checksums)
    second = direction_scene.manifest_for(program(startFrame=120, totalFrames=240, assetIds=sources), IMAGE, checksums)
    assert first["compositionFingerprint"] == second["compositionFingerprint"]
    assert first["windowFingerprint"] != second["windowFingerprint"]
    assert first["startFrame"] + first["frames"] == second["startFrame"]
    assert first["totalFrames"] == 240
    assert "code" not in first
    reordered = direction_scene.manifest_for(program(totalFrames=240, assetIds=sources[::-1]), IMAGE, checksums)
    changed = direction_scene.manifest_for(program(totalFrames=240, assetIds=sources), IMAGE, {**checksums, "two": "3" * 64})
    upgraded = direction_scene.manifest_for(program(totalFrames=240, assetIds=sources), UPGRADED_IMAGE, checksums)
    reparameterized = direction_scene.manifest_for(
        program(totalFrames=240, assetIds=sources, parameters={"distance": 20}), IMAGE, checksums,
    )
    for manifest in [reordered, changed, upgraded, reparameterized]:
        assert manifest["compositionFingerprint"] != first["compositionFingerprint"]


def test_worker_passes_absolute_clock_and_checks_staged_bytes(monkeypatch, tmp_path):
    monkeypatch.setenv("CLICKO_DIRECTION_RENDER_IMAGE", IMAGE)
    source = tmp_path / "source.bin"
    source.write_bytes(b"not media")
    data = program(startFrame=120, totalFrames=360, assetIds=["one"], packages=["gsap"], parameters={"distance": 3})
    manifest = direction_scene.manifest_for(data, IMAGE, {"one": sha256(source.read_bytes()).hexdigest()})
    calls = []

    def fake_container(image, staging, arguments, frames, width, height, cancelled, *, scene_clock):
        calls.append((image, arguments, scene_clock))
        assert (staging / "material-0").read_bytes() == b"not media"
        assert (staging / "parameters.json").read_bytes() == b'{"distance":3}'
        return staging.parent / "scene.mp4"

    monkeypatch.setattr(direction_scene, "render_container", fake_container)
    first = tmp_path / "first"
    first.mkdir()
    direction_scene.render_program(data, first, [source], manifest=manifest)
    assert calls == [(IMAGE, ("node", "480", "480", "120", "gsap"), (120, 360))]
    source.write_bytes(b"modified after admission")
    second = tmp_path / "second"
    second.mkdir()
    with pytest.raises(ValueError, match="direction_material_changed"):
        direction_scene.render_program(data, second, [source], manifest=manifest)
    monkeypatch.setenv("CLICKO_DIRECTION_RENDER_IMAGE", UPGRADED_IMAGE)
    with pytest.raises(ValueError, match="direction_scene_runtime_changed"):
        direction_scene.render_program(data, second, [source], manifest=manifest)
    assert len(calls) == 1


def test_inventory_distinguishes_installed_and_configured_image(monkeypatch):
    monkeypatch.setenv("CLICKO_DIRECTION_RENDER_IMAGE", IMAGE)

    def inspect(args, **kwargs):
        assert args == ["docker", "image", "inspect", "--format", "{{.Id}}", IMAGE]
        assert kwargs["timeout"] == 3
        return CompletedProcess(args, 0, stdout=IMAGE + "\n")

    monkeypatch.setattr(direction_scene.subprocess, "run", inspect)
    data = direction_scene.runtime_inventory()
    assert data["available"] is True
    assert data["windowProtocol"] == "studio.scene-window.v1"
    assert data["outputStartFrame"] == 0
    monkeypatch.setattr(direction_scene.subprocess, "run", lambda args, **_: CompletedProcess(args, 1, stdout=""))
    assert direction_scene.runtime_inventory()["available"] is False


def test_reuses_verified_window_in_the_owning_project_only(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    monkeypatch.setenv("CLICKO_DIRECTION_RENDER_IMAGE", IMAGE)
    monkeypatch.setenv("CLICKO_DIRECTION_SCENE_HOURLY_LIMIT", "10")
    launches = []

    def fake_render(data, directory, paths, cancelled, *, manifest):
        launches.append(manifest)
        output = Path(directory) / "mock-render.mp4"
        output.write_bytes(f"not playable media {len(launches)}".encode())
        return output

    monkeypatch.setattr(direction_scene, "render_program", fake_render)

    with TestClient(app) as client:
        doc, root = project(client, auth)
        payload = program(totalFrames=240).model_dump(mode="json", by_alias=True)

        def render(doc, root, key, **changes):
            request = {"expectedRevision": doc["revision"], "operation": "scene",
                       "program": {**payload, **changes}}
            revision_id = submit(client, auth, root, request, key)
            history = client.get(root + "/direction", headers=auth).json()
            item = next(item for item in history["items"] if item["id"] == revision_id)
            assert item["status"] == "succeeded", item["result"]
            return item

        first = render(doc, root, "window-first")
        again = render(doc, root, "window-reuse")
        assert again["result"]["media"] == first["result"]["media"]
        assert again["result"]["reused"] is True
        assert again["result"]["reusedFromRevisionId"] == first["id"]
        with SessionLocal() as db:
            asset = db.get(LibraryAsset, first["result"]["media"][0]["assetId"])
            storage = get_object_storage(asset.storage_backend)
            with storage.materialize(asset.storage_key) as output:
                output.write_bytes(b"altered cached bytes")
        refreshed = render(doc, root, "window-refreshed-output")
        assert refreshed["result"]["reused"] is False
        assert refreshed["result"]["media"] != first["result"]["media"]
        adj = render(doc, root, "window-adjacent", startFrame=120)
        assert adj["result"]["sceneProgram"]["compositionFingerprint"] == first["result"]["sceneProgram"]["compositionFingerprint"]
        assert adj["result"]["media"] != first["result"]["media"]
        other, other_root = project(client, auth)
        foreign = render(other, other_root, "window-other-project")
        assert foreign["result"]["reused"] is False
        assert foreign["result"]["media"] != first["result"]["media"]
        monkeypatch.setenv("CLICKO_DIRECTION_RENDER_IMAGE", UPGRADED_IMAGE)
        revised = render(doc, root, "window-upgraded-runtime")
        assert revised["result"]["reused"] is False
        assert revised["result"]["sceneProgram"]["image"] == UPGRADED_IMAGE
        assert len(launches) == 5
