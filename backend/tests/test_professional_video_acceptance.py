"""Integration tests with the existing local training cuts, when configured."""

from copy import deepcopy
from io import BytesIO
import json
import os
from pathlib import Path
from time import perf_counter
from urllib.parse import urlsplit
from uuid import uuid4
from zipfile import ZipFile

import opentimelineio as otio
import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.database import SessionLocal
from app.models import LibraryAsset, StudioGenerationJob
from app.providers.studios import timeline_ffmpeg
from app.services.studios.jobs import execute_job_once
from app.studio_app import app
from test_clicko_studio_bridge import headers
from test_mcp_motion_timeline import keyed, new_document
from test_video_timeline_real import setup


def test_professional_ab_audio_roundtrip_using_existing_media(monkeypatch, tmp_path):
    configured = os.getenv("CLICKO_PROFESSIONAL_ARCHIVE")
    if not configured:
        pytest.skip("CLICKO_PROFESSIONAL_ARCHIVE points to the existing local video archive")
    archive = Path(configured)
    intake = {
        "setup": ("clicko-salto-sonoro/01-clique/imagem-base.mp4", "video/mp4"),
        "proof": ("meu-isp-motion/meuisp-hotspot.mp4", "video/mp4"),
        "voice": ("clicko-salto-sonoro/materiais/01-clique-voz.wav", "audio/wav"),
        "confirmation": ("clicko-salto-sonoro/materiais/confirmacao.wav", "audio/wav"),
    }
    auth = setup(monkeypatch, tmp_path)
    with TestClient(app) as client:
        doc = new_document(client, auth)
        project_id = doc["documentId"]
        path = f"/api/v1/studios/v1/video/documents/{project_id}"
        assets = {}
        for role, (filename, mime) in intake.items():
            source = archive / filename
            with source.open("rb") as handle:
                response = client.post(path + "/assembly-materials/attach", headers=keyed(auth, f"media-{role}"),
                                       data={"title": source.name}, files={"file": (source.name, handle, mime)})
            assert response.status_code == 201, response.text
            assets[role] = response.json()["asset"]["id"]
        revision = client.get(path + "/timeline", headers=auth).json()["revision"]

        def clip(role, start, duration, source_start):
            return {"id": role, "assetId": assets[role], "timeline": {"startFrame": start, "durationFrames": duration},
                    "source": {"startMicroseconds": source_start, "durationMicroseconds": duration * 100_000},
                    "transform": {"originalAudioEnabled": False}}

        timeline = {"durationFrames": 240, "frameRate": {"numerator": 30, "denominator": 1}, "tracks": [
            {"kind": "video", "id": "picture", "name": "Imagem", "clips": [
                clip("setup", 0, 60, 2_000_000), clip("proof", 60, 180, 7_000_000),
            ]},
            {"kind": "caption", "id": "titles", "cues": [
                {"id": "title", "text": "A prova", "timeline": {
                    "startFrame": 65, "durationFrames": 28, "eventId": "confirmation",
                }},
            ]},
            {"kind": "marker", "id": "events", "markers": [
                {"id": "confirmation", "frame": 65, "label": "Ação confirmada", "itemId": "proof", "itemFrame": 5},
            ]},
        ]}
        saved = client.put(path + "/timeline", headers=keyed(auth, "professional-setup"),
                           json={"expectedRevision": revision, "timeline": timeline})
        assert saved.status_code == 200, saved.text
        card = str(uuid4())
        added = client.put(path + "/direction/scene-cards", headers=auth,
                           json={"expectedRevision": saved.json()["revision"], "card": {
                               "id": card, "title": "Confirmação no plano de prova", "timelineItemIds": ["proof"],
                           }})
        assert added.status_code == 200, added.text
        sound = client.put(path + f"/direction/scene-cards/{card}/sound", headers=auth, json={
            "expectedRevision": added.json()["revision"],
            "plan": {"intent": "A confirmação coincide com a prova. A fala continua pela emenda.",
                     "layers": [
                         {"assetId": assets["voice"], "role": "voice", "offsetFrames": 15,
                          "sourceDurationFrames": 180, "durationFrames": 180},
                         {"assetId": assets["confirmation"], "role": "effects",
                          "eventAnchor": {"markerId": "confirmation"}},
                     ]},
        })
        assert sound.status_code == 200, sound.text
        revision = sound.json()["revision"]
        operation = {"kind": "ripple", "trackId": "picture", "itemId": "setup", "edge": "out", "deltaFrames": -4}
        simulated = client.post(path + "/timeline/simulate", headers=auth,
                                json={"expectedRevision": revision, "operations": [operation]})
        assert simulated.status_code == 200, simulated.text
        assert simulated.json()["events"]["confirmation"]["frame"] == 61

        def execute(job_id):
            with SessionLocal() as db:
                job = db.get(StudioGenerationJob, job_id)
                assert execute_job_once(db, job) == "succeeded", (job.error_code, job.error_message)
                return job.id, job.result_payload

        def render(body, key):
            current_auth = headers(module="create-video", client="timeline-real")
            response = client.post(path + "/render-jobs", headers=keyed(current_auth, key), json=body)
            assert response.status_code == 202, response.text
            return execute(response.json()["id"])

        monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2] / "mcp-server"))
        import clicko_studios_mcp as mcp

        def api_request(method, url, *, headers, json, files, data, params, **_):
            return client.request(method, urlsplit(url).path, headers=headers, json=json,
                                  files=files, data=data, params=params)

        monkeypatch.setattr(mcp.httpx, "request", api_request)
        monkeypatch.setattr(mcp, "bridge_token",
                            lambda: headers(module="create-video", client="timeline-real")["Authorization"].split()[1])
        comparison = mcp.comparar_timeline(
            project_id, revision, 0, 180, operacoes_b=[operation], ficha_som_id=str(card),
            aguardar_segundos=0, chave="professional-ab",
        )
        outputs = {}
        for side in ("A", "B"):
            submitted = comparison["alternatives"][side]
            assert submitted["status"] == "queued", submitted
            job_id, result = execute(submitted["jobId"])
            outputs[side] = result
            assert [item["frame"] for item in result["soundEvents"]] == [15, 65 if side == "A" else 61]
            assert result["durationSeconds"] == pytest.approx(6, abs=1 / 30)
            assert result["voiceAssetId"] and len(result["waveform"]) >= 20
            assert client.get(f"/api/v1/assets/{result['assetId']}/content", headers=auth).status_code == 200

        assert outputs["A"]["voiceChecksumSha256"] == outputs["B"]["voiceChecksumSha256"]
        root = path + "/timeline/comparisons"
        pair = mcp.consultar_comparacoes_timeline(project_id, comparison["comparisonId"])
        assert set(pair["sides"]) == {"A", "B"}
        assert mcp.consultar_comparacoes_timeline(project_id)["items"][0]["comparisonId"] == comparison["comparisonId"]
        assert client.get(root, headers=headers(module="create-video", client="foreign-preview")).status_code == 404
        assert client.get(path + "/timeline", headers=auth).json()["revision"] == revision

        timings = {"coldSeconds": [], "cachedSeconds": []}
        for index in range(int(os.getenv("CLICKO_PROFESSIONAL_TRIALS", "0"))):
            preview = {"startFrame": index + 1, "endFrame": index + 181, "soundSceneId": card}
            body = {"expectedRevision": revision, "preview": preview}
            for condition in ("cold", "cached"):
                started = perf_counter()
                _, result = render(body, f"professional-benchmark-{index}-{condition}")
                timings[condition + "Seconds"].append(round(perf_counter() - started, 3))
                assert result["cacheHit"] is (condition == "cached")

        auth = headers(module="create-video", client="timeline-real")
        selected = client.put(path + "/timeline", headers=keyed(auth, "apply-professional-b"),
                              json={"expectedRevision": revision, "previewJobId": job_id})
        assert selected.status_code == 200, selected.text
        assert client.get(path + "/timeline", headers=auth).json()["events"]["confirmation"]["frame"] == 61
        restored = client.put(path + "/timeline", headers=keyed(auth, "restore-professional"),
                              json={"expectedRevision": selected.json()["revision"], "restoreRevision": revision})
        assert restored.status_code == 200, restored.text
        assert client.get(path + "/timeline", headers=auth).json()["events"]["confirmation"]["frame"] == 65

        final_timeline = restored.json()["composition"]["mediaTimeline"]
        final_timeline["tracks"].append({"kind": "audio", "id": "dialogue", "name": "Diálogo", "clips": [{
            "id": "narration", "assetId": assets["voice"], "timeline": {"startFrame": 15, "durationFrames": 180},
        }]})
        final = client.put(path + "/timeline", headers=keyed(auth, "professional-final-sound"),
                           json={"expectedRevision": restored.json()["revision"], "timeline": final_timeline})
        assert final.status_code == 200, final.text
        export_id, artifact = render({"expectedRevision": final.json()["revision"]}, "professional-final")
        interchange = path + f"/timeline/exports/{export_id}/interchange"
        bundle = client.get(interchange, headers=auth)
        assert bundle.status_code == 200, bundle.text[:200] if bundle.status_code != 200 else ""
        with ZipFile(BytesIO(bundle.content)) as package:
            assert package.testzip() is None
            reopened = otio.adapters.read_from_string(package.read("sequencia.otio").decode())
            assert reopened.tracks[0].markers[0].marked_range.start_time.value == 65
            assert len(list(reopened.find_clips())) >= 2
            dialogue = next(track for track in reopened.tracks if track.name == "Diálogo")
            assert dialogue[0].duration().value == 15 and dialogue[1].duration().value == 180
            index = json.loads(package.read("plano-clicko.json"))
            assert all(entry["path"] in package.namelist() for entry in index["media"].values())
            assert index["reference"]["checksum"] == artifact["checksumSha256"]
        repeat = client.get(interchange, headers=auth)
        assert repeat.status_code == 200, repeat.text[:200] if repeat.status_code != 200 else ""
        with ZipFile(BytesIO(repeat.content)) as package:
            assert json.loads(package.read("plano-clicko.json")) == index
        assert_interchange_refuses_unavailable_source(client, interchange, auth, assets["proof"])
        acceptance_sequence(client, path, final.json()["revision"], assets, render)
        if destination := os.getenv("CLICKO_PROFESSIONAL_ARTIFACTS"):
            directory = Path(destination)
            directory.mkdir(parents=True, exist_ok=True)
            for side, result in outputs.items():
                video = client.get(f"/api/v1/assets/{result['assetId']}/content", headers=auth)
                (directory / f"tecnico-{side}.mp4").write_bytes(video.content)
                voice = client.get(f"/api/v1/assets/{result['voiceAssetId']}/content", headers=auth)
                (directory / f"diálogo-{side}.wav").write_bytes(voice.content)
            (directory / "recibo.json").write_text(json.dumps(outputs, ensure_ascii=False, indent=2), encoding="utf-8")
            (directory / "tempos.json").write_text(json.dumps(timings, indent=2), encoding="utf-8")
            (directory / "sequencia-clicko.zip").write_bytes(bundle.content)


def assert_interchange_refuses_unavailable_source(client, interchange, auth, asset_id):
    with SessionLocal() as db:
        asset = db.get(LibraryAsset, asset_id)
        location = Path(get_settings().storage_path, asset.storage_key)
        metadata = asset.object_metadata
        asset.object_metadata = {**(metadata or {}), "editingResource": {"licenseExpiresOn": "2000-01-01"}}
        db.commit()
    try:
        assert client.get(interchange, headers=auth).status_code == 409
    finally:
        with SessionLocal() as db:
            db.get(LibraryAsset, asset_id).object_metadata = metadata
            db.commit()

    moved = location.with_name(location.name + ".unavailable")
    location.replace(moved)
    try:
        assert client.get(interchange, headers=auth).status_code == 409
    finally:
        moved.replace(location)


def acceptance_sequence(client, path, revision, assets, render):
    auth = headers(module="create-video", client="timeline-real")
    frame_rate = {"numerator": 30, "denominator": 1}

    def shot(index, role="setup"):
        return {"id": f"shot{index}", "assetId": assets[role],
                "timeline": {"startFrame": index * 45, "durationFrames": 45},
                "source": {"startMicroseconds": 1_500_000, "durationMicroseconds": 1_500_000},
                "transform": {"originalAudioEnabled": False}}

    sequences = {
        "sequences": [
            {"id": f"scene{index}", "revision": 1, "label": f"Cena {index + 1}", "timeline": {
                "durationFrames": 900, "frameRate": frame_rate, "tracks": [
                    {"kind": "video", "id": "picture", "clips": [shot(item) for item in range(20)]},
                    *([{"kind": "caption", "id": "layers", "cues": [
                        {"id": f"text{item}", "text": f"Camada {item + 1}", "timeline": {
                            "startFrame": 10, "durationFrames": 20,
                        }} for item in range(7)
                    ]}] if index == 0 else []),
                ],
            }} for index in range(3)
        ],
        "instances": [
            {"id": f"section{index}", "sequenceId": f"scene{index}", "revision": 1,
             "startFrame": index * 900, "durationFrames": 900}
            for index in range(3)
        ],
    }
    root = {"durationFrames": 2700, "frameRate": frame_rate, "tracks": []}
    prepared = client.put(path + "/timeline", headers=keyed(auth, "acceptance-sequence-root"),
                          json={"expectedRevision": revision, "timeline": root})
    assert prepared.status_code == 200, prepared.text
    initial = client.put(path + "/timeline", headers=keyed(auth, "acceptance-sequences"),
                         json={"expectedRevision": prepared.json()["revision"], "sequences": sequences})
    assert initial.status_code == 200, initial.text
    prior = initial.json()["revision"]
    first_window = {"startFrame": 0, "endFrame": 60}
    _, first = render({"expectedRevision": prior, "preview": first_window}, "acceptance-first-scene")
    revised = deepcopy(sequences)
    new_scene = deepcopy(revised["sequences"][2])
    new_scene["revision"] = 2
    new_scene["timeline"]["tracks"][0]["clips"][0] = shot(0, "proof")
    new_scene["takes"] = [
        {"id": "alternate", "itemId": "shot0", "assetId": assets["proof"], "purpose": "proof",
         "sourceStartMicroseconds": 1_500_000, "sourceDurationMicroseconds": 1_500_000,
         "preferred": True, "reason": "A nova tomada mostra o resultado."},
    ]
    revised["sequences"].append(new_scene)
    revised["instances"][2].update(revision=2, startFrame=900)
    revised["instances"][1]["startFrame"] = 1800
    moved = client.put(path + "/timeline", headers=keyed(auth, "acceptance-move-sequences"),
                       json={"expectedRevision": prior, "sequences": revised})
    assert moved.status_code == 200, moved.text
    current = moved.json()["revision"]
    state = client.get(path + "/timeline", headers=auth).json()
    assert len(state["sequences"]["sequences"]) == 4
    assert state["sequences"]["instances"][2]["startFrame"] == 900
    _, unchanged = render({"expectedRevision": current, "preview": first_window}, "acceptance-reuse-first-scene")
    assert unchanged["cacheHit"] and unchanged["checksumSha256"] == first["checksumSha256"]
