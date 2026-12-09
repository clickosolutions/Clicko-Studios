"""Real media round trip through the scene brief, A/B and edit history."""

from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
from types import SimpleNamespace
from uuid import uuid4
from zipfile import ZipFile

from fastapi.testclient import TestClient
from PIL import Image
import pytest

from app.providers.studios import scene_exchange_media
from app.services.studios import scene_blender
from app.services.studios.timeline_interchange import resolve_alpha_proxy
from app.providers.studios import timeline_ffmpeg as ff
from app.studio_app import app
from test_mcp_motion_timeline import complete, keyed, new_document
from test_timeline_compositions_real import center
from test_video_timeline_real import setup


def ffmpeg(*args):
    return subprocess.check_output([ff.tool("ffmpeg"), "-nostdin", "-v", "error", "-y", *args], timeout=60)


def test_scene_exchange_status_reflects_the_renderer_before_creating_a_project(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    digest = "sha256:" + "a" * 64
    config = SimpleNamespace(environment="production", studio_isolated_queues_enabled=True,
                             celery_task_always_eager=False, studio_blender_runtime_digest=digest,
                             studio_blender_spool=str(tmp_path))
    monkeypatch.setattr(scene_blender, "get_settings", lambda: config)
    monkeypatch.setattr(scene_blender.blender_runtime, "availability", lambda: digest)
    with TestClient(app) as client:
        def transports():
            response = client.get("/api/v1/studios/v1/video/capabilities", headers=auth)
            assert response.status_code == 200, response.text
            return response.json()["sceneExchange"]["tools"]

        formats = {"native": "timeline", "cavalry": "files", "resolve": "files", "capture": "files"}
        assert transports() == {**formats, "blender": "files"}
        marker = tmp_path / "renderer.json"
        marker.write_text(json.dumps({"image": digest}), encoding="utf-8")
        assert transports() == {**formats, "blender": "isolated_queue"}
        os.utime(marker, (0, 0))
        assert transports() == {**formats, "blender": "files"}
        config.studio_isolated_queues_enabled = False
        assert transports() == {**formats, "blender": "files"}
        config.environment = "development"
        assert transports() == {**formats, "blender": "local_queue"}


def test_png_return_preserves_alpha_and_requires_consecutive_frames(tmp_path):
    if not ff.capability().get("losslessComposition"):
        pytest.skip("FFmpeg FFV1 unavailable")
    def archive(name, frames):
        path = tmp_path / name
        frame = BytesIO()
        Image.new("RGBA", (64, 96), (33, 56, 123, 24)).save(frame, "PNG")
        with ZipFile(path, "w") as file:
            for number in frames:
                file.writestr(f"plano_{number:04}.png", frame.getvalue())
        return path

    prepared = scene_exchange_media.encode_png_sequence(archive("valid.zip", [8, 9, 10]), 30, 64, 96, True, 1024**2)
    decoded = ffmpeg("-i", str(prepared), "-pix_fmt", "rgba", "-threads", "1", "-f", "rawvideo", "-")
    assert len(decoded) == 3 * 64 * 96 * 4
    assert decoded[:4] == bytes((33, 56, 123, 24))
    with pytest.raises(ValueError, match="scene_exchange_png_sequence_invalid"):
        scene_exchange_media.encode_png_sequence(archive("gap.zip", [3, 5]), 30, 64, 96, True, 1024**2)


def test_returned_vp9_alpha_is_decoded_as_transparency(tmp_path):
    caps = ff.capability()
    if not caps.get("vp9Alpha"):
        pytest.skip("FFmpeg VP9 alpha decoder unavailable")
    source = tmp_path / "alpha.png"
    plate = Image.new("RGBA", (64, 96), (32, 64, 128, 0))
    plate.paste((190, 35, 90, 255), (16, 24, 48, 72))
    plate.save(source)
    target = tmp_path / "alpha.webm"
    ffmpeg("-loop", "1", "-i", str(source), "-frames:v", "2", "-threads", "1", "-c:v", "libvpx-vp9",
           "-pix_fmt", "yuva420p", "-auto-alt-ref", "0", str(target))
    decoder = ff.alpha_decoder(ff.probe(target))
    assert decoder == "libvpx-vp9"
    decoded = ffmpeg("-c:v", decoder, "-i", str(target), "-pix_fmt", "rgba", "-threads", "1", "-f", "rawvideo", "-")
    alpha = decoded[3::4]
    assert min(alpha) == 0 and max(alpha) == 255
    resolve = tmp_path / "resolve.mov"
    resolve_alpha_proxy(target, resolve, decoder)
    metadata = ff.probe(resolve)["streams"][0]
    assert metadata["codec_name"] == "prores" and metadata["profile"] == "4444"
    counterpart = ffmpeg("-i", str(resolve), "-pix_fmt", "rgba", "-threads", "1", "-f", "rawvideo", "-")
    assert counterpart[3::4] == alpha


def attach(client, root, auth, source, mime):
    response = client.post(root + "/assembly-materials/attach", headers=keyed(auth, source.name + "-exchange"),
                           data={"title": source.stem}, files={"file": (source.name, source.read_bytes(), mime)})
    assert response.status_code == 201, response.text
    return response.json()["asset"]["id"]


def test_exchange_reopens_scene_compares_and_promotes_only_intended_clips(monkeypatch, tmp_path):
    caps = ff.capability()
    if not caps.get("losslessComposition"):
        pytest.skip("FFmpeg timeline unavailable")
    auth = setup(monkeypatch, tmp_path)
    tone = tmp_path / "voz.wav"
    ffmpeg("-f", "lavfi", "-i", "sine=f=440:r=48000:d=2", str(tone))
    fx = tmp_path / "toque.wav"
    ffmpeg("-f", "lavfi", "-i", "sine=f=220:r=48000:d=1", str(fx))
    return_picture = tmp_path / "retorno.mp4"
    source = os.getenv("CLICKO_SCENE_EXCHANGE_TEST_MEDIA")
    camera = ["-i", source, "-vf", "scale=1080:1920:flags=area"] if source else [
        "-f", "lavfi", "-i", "color=c=blue:s=1080x1920:r=30:d=1",
    ]
    ffmpeg(*camera, "-an", "-r", "30", "-frames:v", "30", "-threads", "2",
           "-c:v", caps["detailEncoder"], "-pix_fmt", "yuv420p", str(return_picture))
    source_file = BytesIO()
    with ZipFile(source_file, "w") as archive:
        archive.writestr("comp-example.txt", "Fixture de projeto editável")

    with TestClient(app) as client:
        doc = new_document(client, auth)
        root = f"/api/v1/studios/v1/video/documents/{doc['documentId']}"
        voice = attach(client, root, auth, tone, "audio/wav")
        revision = client.get(root + "/timeline", headers=auth).json()["revision"]
        composition = client.put(root + "/direction/compositions/prova", headers=keyed(auth, "prepare-original"),
                                 json={"expectedRevision": revision, "composition": {
                                     "durationFrames": 60, "background": "#d42121", "layers": [
                                         {"id": "sample", "kind": "rect", "label": "Elemento", "color": "#d42121",
                                          "width": 40, "height": 40, "x": 270, "y": 480},
                                     ],
                                 }})
        assert composition.status_code == 200, composition.text
        composition_id = composition.json()["compositionRevisionId"]
        timeline = {"durationFrames": 60, "tracks": [
            {"kind": "video", "id": "picture", "clips": [
                {"id": item, "compositionRevisionId": composition_id,
                 "timeline": {"startFrame": start, "durationFrames": length}}
                for item, start, length in [("left", 0, 15), ("focus", 15, 30), ("right", 45, 15)]
            ]},
            {"kind": "audio", "id": "voice", "clips": [
                {"id": "voice-guide", "assetId": voice, "timeline": {"startFrame": 0, "durationFrames": 60}},
            ]},
            {"kind": "audio", "id": "fx", "clips": [
                {"id": "touch", "assetId": voice, "timeline": {"startFrame": 15, "durationFrames": 30}},
            ]},
        ]}
        saved = client.put(root + "/timeline", headers=keyed(auth, "save-original-seq"),
                           json={"expectedRevision": revision, "timeline": timeline})
        assert saved.status_code == 200, saved.text
        card = str(uuid4())
        intent = {"expectation": "A forma está parada.", "discovery": "A imagem muda depois do gesto.",
                  "evidenceToSee": "Mudança no quadro.", "viewingQuestion": "Em que momento a imagem mudou?"}
        card_result = client.put(root + "/direction/scene-cards", headers=auth, json={
            "expectedRevision": saved.json()["revision"], "card": {
                "id": card, "title": "Prova", "timelineItemIds": ["focus"], "directionIntent": intent,
            },
        })
        assert card_result.status_code == 200, card_result.text
        revision = card_result.json()["revision"]
        route = root + f"/direction/scene-cards/{card}/exchange"
        brief = client.get(route + "/brief", headers=auth, params={"revision": revision, "package": "true",
                                                                    "source_asset_id": voice})
        assert brief.status_code == 200, brief.text
        with ZipFile(BytesIO(brief.content)) as package:
            manifest = json.loads(package.read("cena-clicko.json"))
            assert manifest["scene"]["directionIntent"]["discovery"] == intent["discovery"]
            assert manifest["startFrame"] == 15 and manifest["endFrame"] == 45
            assert package.read(manifest["files"][voice]) == tone.read_bytes()
        data = {"expectedRevision": revision, "tool": "resolve", "label": "Variante de acabamento",
                "targets": [{"trackId": "picture", "itemId": "focus"}], "sourceAssetIds": [voice]}
        files = [("media", ("retorno.mp4", return_picture.read_bytes(), "video/mp4")),
                 ("source", ("projeto.zip", source_file.getvalue(), "application/zip"))]
        response = client.post(route, headers=keyed(auth, "retorno-A-01"), data={"manifest": json.dumps(data)}, files=files)
        assert response.status_code == 201, response.text
        receipt = response.json()
        assert client.post(route, headers=keyed(auth, "retorno-A-01"),
                           data={"manifest": json.dumps(data)}, files=files).json() == receipt
        rejected = client.post(route, headers=keyed(auth, "retorno-bad"), files=files, data={"manifest": json.dumps({
            **data, "targets": [{"trackId": "picture", "itemId": "right"}],
        })})
        assert rejected.status_code == 422
        assert rejected.json()["detail"]["code"] == "scene_exchange_target_outside_scene"
        returned_audio = client.post(route, headers=keyed(auth, "retorno-audio-01"),
                                     files=[("media", ("toque.wav", fx.read_bytes(), "audio/wav")), files[1]],
                                     data={"manifest": json.dumps({
                                         **data, "parentExchangeId": receipt["exchangeId"],
                                         "targets": [{"trackId": "fx", "itemId": "touch"}],
                                     })})
        assert returned_audio.status_code == 201, returned_audio.text
        assert returned_audio.json()["media"][-1]["role"] == "audio"
        invalid_audio = client.post(route, headers=keyed(auth, "retorno-audio-bad"), files=files,
                                    data={"manifest": json.dumps({
                                        **data, "targets": [{"trackId": "fx", "itemId": "touch"}],
                                    })})
        assert invalid_audio.status_code == 422
        assert client.get(root + "/timeline", headers=auth).json()["revision"] == revision

        def preview(key, preview_options=None):
            request = {"expectedRevision": revision, "preview": {
                "startFrame": 10, "endFrame": 50, "quality": "detail", **(preview_options or {}),
            }}
            result = client.post(root + "/render-jobs", headers=keyed(auth, key), json=request)
            assert result.status_code == 202, result.text
            job_id = result.json()["id"]
            render = complete(job_id)
            file = tmp_path / (key + ".mp4")
            file.write_bytes(client.get(render["downloadUrl"], headers=auth).content)
            return job_id, file

        _, a = preview("exchange-preview-A")
        winner, b = preview("exchange-preview-B", {"operations": receipt["operations"]})
        for frame in (2, 38):
            assert max(abs(x - y) for x, y in zip(center(a, frame), center(b, frame), strict=True)) <= 12
        assert max(abs(x - y) for x, y in zip(center(a, 12), center(b, 12), strict=True)) >= 34
        assert ffmpeg("-i", str(a), "-vn", "-f", "s16le", "-") == ffmpeg("-i", str(b), "-vn", "-f", "s16le", "-")
        applied = client.put(root + "/timeline", headers=keyed(auth, "apply-exchange-preview"),
                             json={"expectedRevision": revision, "previewJobId": winner})
        assert applied.status_code == 200, applied.text
        listing = client.get(route, headers=auth).json()["items"]
        view = next(item for item in listing if item["exchangeId"] == receipt["exchangeId"])
        assert view["basisChanged"] and view["inCurrentCut"]
        project = next(item for item in receipt["media"] if item["role"] == "project")
        assert client.get(f"/api/v1/assets/{project['assetId']}/content", headers=auth).content == source_file.getvalue()
        restored = client.put(root + "/timeline", headers=keyed(auth, "restore-exchange-base"),
                              json={"expectedRevision": applied.json()["revision"], "restoreRevision": revision})
        assert restored.status_code == 200, restored.text
        assert restored.json()["composition"]["mediaTimeline"]["tracks"][0]["clips"][1]["compositionRevisionId"] == composition_id
