"""Versioned authored layers and reuse of the actual compiled window."""

from copy import deepcopy
from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from PIL import Image

from app.config import get_settings
from app.database import SessionLocal
from app.domain.studios.layered_scene import LayeredScene
from app.models import LibraryAsset, StudioGenerationJob, VideoDirectionRevision
from app.providers.studios import layered_scene_worker, timeline_ffmpeg
from app.providers.studios.layered_scene_worker import compose
from app.services.object_storage import sha256_file
from app.services.studios.layered_scenes import affected_ranges, compile_render, render_window
from app.studio_app import app
from test_clicko_studio_bridge import headers
from test_mcp_motion_timeline import complete, keyed, new_document
from test_video_timeline_real import setup


def design():
    return {"durationFrames": 240, "background": "#111122", "layers": [
        {"id": "phone", "label": "Telefone", "kind": "rect", "width": 200, "height": 300, "x": 270, "y": 510,
         "color": "#336699", "depth": .4},
        {"id": "proof", "label": "Estado final", "kind": "ellipse", "width": 40, "height": 40, "x": 270, "y": 520,
         "color": "#ccffaa", "startFrame": 120,
         "keyframes": [{"property": "scale", "frame": 120, "value": .5},
                       {"property": "scale", "frame": 150, "value": 2, "easing": "ease-out"}]},
    ]}


def test_renderer_preserves_curve_clock_and_remasks_only_the_edited_window():
    value = design()
    before = LayeredScene.model_validate(value)
    value["layers"][1]["color"] = "#ff3333"
    after = LayeredScene.model_validate(value)
    assert compile_render(before, 0, 120) == compile_render(after, 0, 120)
    assert compile_render(before, 120, 240) != compile_render(after, 120, 240)
    scene, _ = render_window(before, 0, 240)
    projected, _ = render_window(before, 129, 139)
    assert compose(scene, 136).tobytes() == compose(projected, 136).tobytes()
    assert compose(scene, 136).getpixel((270, 520)) == (204, 255, 170)
    assert compose(render_window(before, 129, 139, ["proof"])[0], 136).getpixel((270, 520)) == (51, 102, 153)


def test_camera_key_and_image_mask_are_independent_controls(monkeypatch):
    value = design()
    value["camera"] = {"keyframes": [
        {"property": "zoom", "frame": frame, "value": zoom} for frame, zoom in [(0, 1), (60, 1), (90, 1.2), (120, 1)]
    ]}
    value["layers"][0].update(kind="image", assetId="image", shape="ellipse")
    before = LayeredScene.model_validate(value)
    value["camera"]["keyframes"][2]["value"] = 1.1
    assert affected_ranges(before, LayeredScene.model_validate(value)) == [{"startFrame": 60, "endFrame": 120}]
    monkeypatch.setattr(layered_scene_worker, "source", lambda _: Image.new("RGBA", (80, 80), "blue"))
    cut, _ = render_window(before, 0, 60)
    assert compose(cut, 0).getpixel((270, 505)) == (0, 0, 255)
    assert compose(cut, 0).getpixel((190, 390)) == (17, 17, 34)
    value["layers"][0]["shape"] = "square"
    square, _ = render_window(LayeredScene.model_validate(value), 0, 60)
    assert compose(square, 0).getpixel((192, 392)) == (0, 0, 255)


def test_composition_revisions_keep_the_montage_and_reject_stale_edits(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    with TestClient(app) as client:
        start = new_document(client, auth)
        path = f"/api/v1/studios/v1/video/documents/{start['documentId']}"
        url = path + "/direction/compositions/threshold"
        initial = {"expectedRevision": start["revision"], "composition": design()}
        a = client.put(url, headers=keyed(auth, "edit-composition-01"), json=initial)
        assert a.status_code == 200, a.text
        previous = a.json()["compositionRevisionId"]
        patch = {"expectedRevision": start["revision"], "baseCompositionRevisionId": previous,
                 "changes": [{"target": "proof", "values": {"color": "#ff3333"}}]}
        b = client.put(url, headers=keyed(auth, "edit-composition-02"), json=patch)
        assert b.status_code == 200, b.text
        assert b.json()["affected"] == [{"startFrame": 120, "endFrame": 240}]
        retry = client.put(url, headers=keyed(auth, "edit-composition-02"), json=patch)
        assert retry.json() == b.json()
        conflict = client.put(url, headers=keyed(auth, "edit-composition-03"), json=patch)
        assert conflict.status_code == 409
        old = client.get(url, headers=auth, params={"revision_id": previous}).json()
        assert old["composition"]["layers"][1]["color"] == "#ccffaa"
        assert client.get(url, headers=auth).json()["composition"]["layers"][1]["color"] == "#ff3333"
        assert client.get(path + "/timeline", headers=auth).json()["revision"] == start["revision"]
        assert client.get(path + "/direction", headers=auth).json()["items"] == []
        assert client.get(url, headers=headers(module="create-video", client="outside-composition")).status_code == 404
        invalid = deepcopy(patch)
        invalid["baseCompositionRevisionId"] = b.json()["compositionRevisionId"]
        invalid["changes"][0]["values"] = {"id": "wrong"}
        rejected = client.put(url, headers=keyed(auth, "edit-composition-04"), json=invalid)
        assert rejected.status_code == 422


def test_alternative_captures_project_checksum_without_touching_montage(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    monkeypatch.setattr(timeline_ffmpeg, "capability", lambda: {"available": True, "version": "test"})

    def renderer(contract, paths, directory, media_info, cancelled, *, preview):
        source = contract.composition.media_timeline.tracks[0].clips[0].asset_id
        assert source in paths
        output = directory / "dummy.mp4"
        output.write_bytes(b"isolated renderer test")
        return output, {"width": 540, "height": 960, "durationSeconds": 2, "frameRate": 30}

    monkeypatch.setattr(timeline_ffmpeg, "render", renderer)
    with TestClient(app) as client:
        doc = new_document(client, auth)
        path = f"/api/v1/studios/v1/video/documents/{doc['documentId']}"
        timeline_url = path + "/timeline"
        assets = {}
        with SessionLocal() as db:
            for identifier, color in (("base-picture", "blue"), ("alternate-picture", "lime"), ("unlinked", "white")):
                key = f"{doc['workspaceId']}/raw/{identifier}.png"
                location = Path(get_settings().storage_path, key)
                location.parent.mkdir(exist_ok=True, parents=True)
                Image.new("RGB", (40, 40), color).save(location)
                assets[identifier] = location
                db.add(LibraryAsset(id=identifier, workspace_id=doc["workspaceId"], title=identifier,
                                    asset_type="image", media_type="image/png", storage_backend="local",
                                    storage_key=key, size_bytes=location.stat().st_size,
                                    checksum_sha256=sha256_file(location)))
            db.add(VideoDirectionRevision(document_id=doc["documentId"], document_revision=1,
                request_key="candidate-verified", operation="scene", status="succeeded", input_snapshot={},
                result={"media": [{"assetId": "base-picture"}, {"assetId": "alternate-picture"}]}))
            db.commit()
        timeline = {"durationFrames": 60, "tracks": [{"kind": "video", "id": "image", "clips": [
            {"id": "frame", "assetId": "base-picture", "timeline": {"startFrame": 0, "durationFrames": 60}},
        ]}]}
        saved = client.put(timeline_url, headers=keyed(auth, "reference-picture"),
                           json={"expectedRevision": doc["revision"], "timeline": timeline})
        assert saved.status_code == 200, saved.text
        revision = saved.json()["revision"]
        body = {"expectedRevision": revision, "preview": {"startFrame": 0, "endFrame": 60, "operations": [
            {"kind": "replace", "trackId": "image", "itemId": "frame", "assetId": "alternate-picture"},
        ]}}
        rejected = deepcopy(body)
        rejected["preview"]["operations"][0]["assetId"] = "unlinked"
        assert client.post(path + "/render-jobs", headers=keyed(auth, "unlinked-ab"), json=rejected).status_code == 422
        preview = client.post(path + "/render-jobs", headers=keyed(auth, "alt-verified"), json=body)
        assert preview.status_code == 202, preview.text
        job_id = preview.json()["id"]
        with SessionLocal() as db:
            record = db.get(StudioGenerationJob, job_id).request_payload
            assert record["timelineCandidateAssets"][0]["checksum"] == sha256_file(assets["alternate-picture"])
            assert all(item["id"] != "alternate-picture" for item in record["documentSnapshot"]["assets"])
        assert client.get(timeline_url, headers=auth).json()["revision"] == revision
        complete(job_id)

        original = assets["alternate-picture"].read_bytes()
        assets["alternate-picture"].write_bytes(b"changed after the preview")
        command = {"expectedRevision": revision, "previewJobId": job_id}
        changed = client.put(timeline_url, headers=keyed(auth, "reject-changed-asset"), json=command)
        assert changed.json()["detail"]["code"] == "timeline_candidate_material_changed"
        assets["alternate-picture"].write_bytes(original)
        selected = client.put(timeline_url, headers=keyed(auth, "apply-verified-asset"), json=command)
        assert selected.status_code == 200, selected.text
        assert selected.json()["composition"]["mediaTimeline"]["tracks"][0]["clips"][0]["assetId"] == "alternate-picture"

def surface_design():
    return {
        "durationFrames": 100, "transparent": True,
        "layers": [
            {"id": "screen", "kind": "group", "label": "Tela", "width": 120, "height": 190,
             "surfaceKeys": [
                 {"frame": 0, "corners": [[.2, .23], [.45, .25], [.42, .56], [.18, .51]]},
                 {"frame": 30, "corners": [[.26, .23], [.5, .21], [.56, .54], [.25, .53]]},
                 {"frame": 60, "corners": [[.53, .28], [.83, .3], [.8, .55], [.5, .58]]},
                 {"frame": 90, "corners": [[.56, .15], [.78, .18], [.8, .4], [.58, .45]]},
             ]},
            {"id": "panel", "kind": "rect", "label": "Painel", "parentId": "screen",
             "width": 120, "height": 190, "color": "#2244cc", "endFrame": 50},
            {"id": "paid", "kind": "rect", "label": "Pago", "parentId": "screen", "maskLayerId": "hole",
             "width": 120, "height": 190, "color": "#22cc44", "startFrame": 50},
            {"id": "hole", "kind": "ellipse", "label": "Máscara", "parentId": "screen", "maskOnly": True,
             "width": 94, "height": 146, "startFrame": 50},
        ],
    }


def test_surface_rerenders_only_relevant_poses_and_preserves_editable_layers():
    design = surface_design()
    scene = LayeredScene.model_validate(design)
    whole, _ = render_window(scene, 0, 100)
    part, _ = render_window(scene, 53, 70)
    assert compose(part, 60, 1080, 1920).tobytes() == compose(whole, 60, 1080, 1920).tobytes()
    initial = compose(whole, 0)
    paid = compose(whole, 60)
    assert initial.getpixel((170, 368)) == (34, 68, 204, 255)
    assert paid.getpixel((170, 368))[3] == 0
    assert paid.getpixel((360, 400)) == (34, 204, 68, 255)
    assert paid.getpixel((292, 283))[3] == 0
    design["layers"][0]["surfaceKeys"][-1]["corners"][0][0] = .57
    after = LayeredScene.model_validate(design)
    assert compile_render(scene, 0, 60) == compile_render(after, 0, 60)
    assert compile_render(scene, 63, 74) != compile_render(after, 63, 74)
    assert affected_ranges(scene, after) == [{"startFrame": 60, "endFrame": 100}]


def test_surface_rejects_flipped_interpolation_and_cross_surface_matte():
    value = surface_design()
    first = value["layers"][0]["surfaceKeys"][0]["corners"]
    value["layers"][0]["surfaceKeys"][1]["corners"] = first[2:] + first[:2]
    with pytest.raises(ValueError, match="scene_composition_surface_invalid_geometry"):
        LayeredScene.model_validate(value)
    value = surface_design()
    value["layers"][-1].pop("parentId")
    with pytest.raises(ValueError, match="scene_composition_surface_matte_outside_group"):
        LayeredScene.model_validate(value)
