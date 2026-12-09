
"""Check real scene previews, master, and revision promotion without paid media."""
from io import BytesIO
import subprocess
from zipfile import ZipFile

from fastapi.testclient import TestClient
from PIL import Image
import pytest

from app.database import SessionLocal
from app.models import StudioGenerationJob
from app.providers.studios import timeline_ffmpeg
from app.services.studios.timeline_interchange import write_bundle
from app.studio_app import app
from test_mcp_motion_timeline import complete, keyed, new_document
from test_video_timeline_real import setup


def render_design(event=76):
    return {"durationFrames": 210, "background": "#131b3b", "layers": [
        {"id": "body", "label": "Passe", "kind": "group", "width": 1, "height": 1, "x": 270, "y": 480,
         "keyframes": [{"property": "x", "frame": 30, "value": 150},
                       {"property": "x", "frame": 69, "value": 270, "bezier": [.18, .7, .34, 1]}]},
        {"id": "surface", "parentId": "body", "label": "Estado inicial", "kind": "rect",
         "width": 170, "height": 200, "color": "#4165ee", "shape": "rounded"},
        {"id": "matte", "label": "Janela", "kind": "ellipse", "parentId": "body",
         "width": 110, "height": 110, "maskOnly": True},
        {"id": "active", "label": "Passe ativo", "kind": "rect", "parentId": "body",
         "width": 166, "height": 188, "maskLayerId": "matte", "color": "#6eefaa", "startFrame": event},
        {"id": "route", "label": "Trajeto", "kind": "path", "width": 170, "height": 78,
         "x": 270, "y": 670, "path": [[0, .2], [.5, .8], [1, .2]], "strokeWidth": 7,
         "keyframes": [{"property": "pathProgress", "frame": 42, "value": 0},
                       {"property": "pathProgress", "frame": 80, "value": 1}]},
    ]}


def center(path, frame):
    output = subprocess.run([
        timeline_ffmpeg.tool("ffmpeg"), "-v", "error", "-threads", "1", "-i", str(path),
        "-vf", f"select=eq(n\\,{frame}),crop=16:16:(iw-16)/2:(ih-16)/2", "-frames:v", "1", "-threads", "1",
        "-c:v", "png", "-f", "image2pipe", "-",
    ], check=True, capture_output=True, timeout=30).stdout
    return Image.open(BytesIO(output)).convert("RGB").getpixel((8, 8))


def test_pinned_composition_survives_seek_rerender_and_interchange(monkeypatch, tmp_path):
    if not timeline_ffmpeg.capability().get("losslessComposition"):
        pytest.skip("FFmpeg lossless compositor unavailable")
    auth = setup(monkeypatch, tmp_path)
    with TestClient(app) as client:
        doc = new_document(client, auth)
        root = f"/api/v1/studios/v1/video/documents/{doc['documentId']}"
        route = root + "/direction/compositions/pass"
        edit = client.put(route, headers=keyed(auth, "origin-motion-pass"),
                          json={"expectedRevision": doc["revision"], "composition": render_design()})
        assert edit.status_code == 200, edit.text
        a_id = edit.json()["compositionRevisionId"]
        clip = {"id": "pass", "compositionRevisionId": a_id,
                "timeline": {"startFrame": 12, "durationFrames": 150},
                "source": {"startMicroseconds": 1_000_000, "durationMicroseconds": 5_000_000}}
        timeline = {"durationFrames": 180, "tracks": [{"id": "picture", "kind": "video", "clips": [clip]}]}
        saved = client.put(root + "/timeline", headers=keyed(auth, "mount-motion-pass"),
                           json={"expectedRevision": doc["revision"], "timeline": timeline})
        assert saved.status_code == 200, saved.text
        revision = saved.json()["revision"]
        edit = client.put(route, headers=keyed(auth, "edit-motion-pass"),
                          json={"expectedRevision": revision, "baseCompositionRevisionId": a_id,
                                "composition": render_design(event=104)})
        assert edit.status_code == 200, edit.text
        b_id = edit.json()["compositionRevisionId"]

        def queue(key, preview=None):
            request = {"expectedRevision": revision}
            if preview:
                request["preview"] = preview
            result = client.post(root + "/render-jobs", headers=keyed(auth, key), json=request)
            assert result.status_code == 202, result.text
            return result.json()["id"]

        def render(key, preview=None):
            job_id = queue(key, preview)
            result = complete(job_id)
            asset = client.get(result["downloadUrl"], headers=auth)
            assert asset.status_code == 200, asset.text
            file = tmp_path / f"{key}.mp4"
            file.write_bytes(asset.content)
            return job_id, result, file

        foreign = new_document(client, auth)
        denied_path = f"/api/v1/studios/v1/video/documents/{foreign['documentId']}/timeline"
        denied = client.put(denied_path, headers=keyed(auth, "reject-external-composition"),
                            json={"expectedRevision": foreign["revision"], "timeline": timeline})
        assert denied.status_code == 422, denied.text

        preview = {"startFrame": 55, "endFrame": 100, "quality": "detail"}
        changed = [{"trackId": "picture", "itemId": "pass", "changes": {"compositionRevisionId": b_id}}]
        _, a, first = render("preview-motion-original", preview)
        b_job, b, second = render("preview-motion-variant", {**preview, "changes": changed})
        master_id, master, full = render("master-motion-composition")
        assert [(a["width"], a["height"]), (b["width"], b["height"])] == [(master["width"], master["height"])] * 2
        assert a["compositionWindows"][0]["startFrame"] == 73
        assert a["compositionWindows"][0]["endFrame"] == 118
        assert a["compositionWindows"][0]["assetId"].endswith(a_id)
        assert b["compositionWindows"][0]["assetId"].endswith(b_id)
        assert center(first, 10)[1] > 190 and center(second, 10)[2] > 180 and center(second, 10)[1] < 140
        assert max(abs(x-y) for x,y in zip(center(first, 10), center(full, 65))) < 8
        assert center(first, 0)[2] > 170 and center(second, 44)[1] > 190
        assert a["motionReview"]["status"] == "sampled"
        assert first.read_bytes() != second.read_bytes()
        for artifact in (first, second):
            report = timeline_ffmpeg.probe(artifact)
            assert report["streams"][0]["color_space"] == "bt709"
            assert report["streams"][0]["color_range"] == "tv"
        early = {"startFrame": 25, "endFrame": 38}
        _, earlier, _ = render("preview-scene-before", early)
        _, cached, _ = render("preview-scene-with-later-change", {**early, "changes": changed})
        assert earlier["checksumSha256"] == cached["checksumSha256"] and cached["cacheHit"]
        assert cached["compositionWindows"][0]["assetId"].endswith(b_id)
        with SessionLocal() as db:
            bundle = tmp_path / "editavel.zip"
            write_bundle(db, db.get(StudioGenerationJob, master_id), bundle)
        with ZipFile(bundle) as packed:
            assert a_id.encode() in packed.read("plano-clicko.json")
        promoted = client.put(root + "/timeline", headers=keyed(auth, "promote-motion-pass"),
                              json={"expectedRevision": revision, "previewJobId": b_job})
        assert promoted.status_code == 200, promoted.text
        selected = promoted.json()["composition"]["mediaTimeline"]["tracks"][0]["clips"][0]
        assert selected["compositionRevisionId"] == b_id and selected["timeline"] == clip["timeline"]

        def excerpt(identifier, start, source_start):
            return {"id": identifier, "compositionRevisionId": a_id,
                    "timeline": {"startFrame": start, "durationFrames": 12},
                    "source": {"startMicroseconds": round(source_start / 30 * 1_000_000), "durationMicroseconds": 400_000}}

        sequence = {"durationFrames": 24, "tracks": [{"id": "picture", "kind": "video", "clips": [
            excerpt("before", 0, 50), excerpt("after", 12, 170),
        ]}]}
        changed = client.put(root + "/timeline", headers=keyed(auth, "install-discontinuous-clip"),
                             json={"expectedRevision": promoted.json()["revision"], "timeline": sequence})
        assert changed.status_code == 200, changed.text
        revision = changed.json()["revision"]
        _, result, separated = render("discontinuous-composition", {"startFrame": 0, "endFrame": 24})
        windows = result["compositionWindows"]
        assert [(w["itemIds"], w["startFrame"], w["endFrame"]) for w in windows] == [
            (["before"], 50, 62), (["after"], 170, 182),
        ]
        assert center(separated, 8)[2] > 180 and center(separated, 18)[1] > 190
