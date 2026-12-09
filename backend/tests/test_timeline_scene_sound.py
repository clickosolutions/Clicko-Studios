"""Native motion sound and editorial links exercised without rendering media."""

from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.domain.studios.contracts import MediaTimelineV1
from app.domain.studios.video_direction import MixWindow
from app.models import LibraryAsset, StudioGenerationJob
from app.providers.studios import direction_media, timeline_ffmpeg
from app.services.studios import scene_sound, video_direction
from app.studio_app import app
from test_video_frontend_contract import draft
from test_video_timeline_real import setup


def motion_timeline():
    return {
        "durationFrames": 120,
        "tracks": [
            {"id": "titles", "kind": "caption", "cues": [
                {"id": "proof", "text": "A prova aparece", "timeline": {"startFrame": 20, "durationFrames": 30}},
            ]},
            {"id": "events", "kind": "marker", "markers": [
                {"id": "reveal", "frame": 25, "label": "Prova", "itemId": "proof", "itemFrame": 5},
                {"id": "bed", "frame": 4, "label": "Trilha independente"},
            ]},
        ],
    }


def test_event_rebases_source_trim_and_reports_replacement():
    data = motion_timeline()
    data["tracks"][0] = {"id": "video", "kind": "video", "clips": [
        {"id": "proof", "assetId": "original", "timeline": {"startFrame": 20, "durationFrames": 30}},
    ]}
    timeline = MediaTimelineV1.model_validate(data)
    clip = data["tracks"][0]["clips"][0]
    clip["source"] = {"startMicroseconds": 100_000, "durationMicroseconds": 900_000}
    clip["timeline"]["startFrame"] = 24
    moved = scene_sound.rebase_timeline_markers(timeline, MediaTimelineV1.model_validate(data))
    assert scene_sound.timeline_events(moved) == {
        "reveal": {"frame": 26, "issue": None},
        "bed": {"frame": 4, "issue": None},
    }

    moved_data = moved.model_dump(by_alias=True, mode="json")
    trimmed = deepcopy(moved_data)
    trimmed["tracks"][0]["clips"][0]["source"]["startMicroseconds"] = 180_000
    removed = scene_sound.rebase_timeline_markers(moved, MediaTimelineV1.model_validate(trimmed))
    assert scene_sound.timeline_events(removed)["reveal"] == {"frame": None, "issue": "anchor_trimmed"}

    moved_data["tracks"][0]["clips"][0]["assetId"] = "replacement"
    replaced = scene_sound.rebase_timeline_markers(moved, MediaTimelineV1.model_validate(moved_data))
    assert scene_sound.timeline_events(replaced)["reveal"] == {"frame": None, "issue": "anchor_source_changed"}


def test_sound_event_cannot_use_stale_start_of_unresolved_highlight():
    data = motion_timeline()
    data["tracks"][0]["cues"].append({
        "id": "highlight", "text": "Destaque",
        "timeline": {"startFrame": 10, "durationFrames": 8, "eventId": "reveal", "eventOffsetFrames": 2},
    })
    data["tracks"][1]["markers"].append(
        {"id": "accent", "frame": 10, "label": "Destaque", "itemId": "highlight", "itemFrame": 0},
    )
    timeline = MediaTimelineV1.model_validate(data)
    assert scene_sound.resolved_timeline_events(timeline)["accent"] == {"frame": 27, "issue": None}

    data["tracks"][0]["cues"].pop(0)
    unresolved = MediaTimelineV1.model_validate(data)
    assert scene_sound.resolved_timeline_events(unresolved)["accent"] == {
        "frame": None, "issue": "anchor_dependency_unresolved",
    }


def test_native_sound_route_aligns_event_preserves_voice_and_rejects_removed_anchor(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    captured = {}

    def mix(clock, layers, paths, directory, *args, **kwargs):
        captured.update(clock=clock, layers={layer.role: layer.offset_frames for layer in layers})
        return Path(directory) / "no-media.wav", {"durationSeconds": 4}

    def store(db, doc, row, path, title, kind, **kwargs):
        captured["assetMetadata"] = kwargs["details"]

    monkeypatch.setattr(video_direction, "materialize", lambda *_: tmp_path / "mock-input")
    monkeypatch.setattr(video_direction, "store_media", store)
    monkeypatch.setattr(direction_media, "mix", mix)
    monkeypatch.setattr(direction_media, "mix_review", lambda *args, **kwargs: {"warnings": []})
    with TestClient(app) as client:
        workspace = client.get("/api/v1/studios/v1/bridge/session", headers=auth).json()["workspace"]["id"]
        body = draft(workspace)
        body["composition"]["narrative"] = {"assemblyEngine": "moneyprinterturbo", "editingMode": "motion"}
        body["composition"]["mediaTimeline"] = motion_timeline()
        response = client.post("/api/v1/studios/v1/documents", headers=auth, json=body)
        assert response.status_code == 201, response.text
        created = response.json()
        base = f"/api/v1/studios/v1/video/documents/{created['documentId']}"
        revision = created["revision"]

        takes = [str(uuid4()), str(uuid4())]
        with SessionLocal() as db:
            for asset_id, (lufs, peak) in zip(takes, [(-24, -9), (-18, -4)], strict=True):
                db.add(LibraryAsset(
                    id=asset_id, workspace_id=workspace, title="Tomada de teste", asset_type="audio",
                    media_type="audio/wav", storage_key=f"test/{asset_id}.wav", checksum_sha256="1" * 64,
                    object_metadata={"editingResource": {"usageEvidence": "origem de teste"},
                                     "audioInspection": {"integratedLufs": lufs, "truePeakDbtp": peak}},
                ))
            db.commit()
        for asset_id in takes:
            attached = client.put(f"{base}/direction/sound-materials/{asset_id}", headers=auth,
                                  json={"expectedRevision": revision})
            assert attached.status_code == 200, attached.text
            revision = attached.json()["revision"]

        card_id = str(uuid4())
        response = client.put(base + "/direction/scene-cards", headers=auth, json={
            "expectedRevision": revision,
            "card": {"id": card_id, "title": "Descoberta", "timelineItemIds": ["proof"], "proofHoldFrames": 12},
        })
        assert response.status_code == 200, response.text
        sound = f"{base}/direction/scene-cards/{card_id}/sound"
        saved = client.put(sound, headers=auth, json={
            "expectedRevision": response.json()["revision"],
            "plan": {
                "intent": "Pergunta, revelação e pausa",
                "layers": [
                    {"assetId": takes[0], "role": "voice", "offsetFrames": 3},
                    {"assetId": takes[1], "role": "effects", "eventAnchor": {"markerId": "reveal", "offsetFrames": -2}},
                ],
                "voiceLines": [{"text": "A prova aparece", "emphasis": "prova", "takeAssetIds": takes,
                                "selectedTakeAssetId": takes[0]}],
            },
        })
        assert saved.status_code == 200, saved.text
        first = client.get(sound, headers=auth).json()
        assert not first["stale"]
        assert [item["frame"] for item in first["events"]] == [3, 23]
        assert [take["playbackGainDb"] for take in first["voiceTakes"][0]["takes"]] == [4, -2]

        timeline = saved.json()["composition"]["mediaTimeline"]
        timeline["tracks"][0]["cues"][0]["timeline"]["startFrame"] += 4
        moved = client.put(base + "/timeline", headers={**auth, "Idempotency-Key": "move-title-four"},
                           json={"expectedRevision": saved.json()["revision"], "timeline": timeline})
        assert moved.status_code == 200, moved.text
        revision = moved.json()["revision"]
        revised = client.get(sound, headers=auth).json()
        assert revised["stale"] and revised["basis"]["timelineFingerprint"] != first["basis"]["timelineFingerprint"]
        assert [item["frame"] for item in revised["events"]] == [3, 27]
        positions = client.get(base + "/direction/scene-positions", headers=auth).json()
        assert positions[card_id]["timelineItems"]["proof"]["startFrame"] == 24

        monkeypatch.setattr(timeline_ffmpeg, "capability", lambda: {"available": True})
        audition = client.post(base + "/render-jobs", headers={**auth, "Idempotency-Key": "voice-audition"},
                               json={"expectedRevision": revision, "preview": {
                                   "startFrame": 0, "endFrame": 60, "soundSceneId": card_id,
                                   "soundChoice": {"roles": ["voice"], "voiceTake": {
                                       "lineIndex": 0, "layerIndex": 0, "assetId": takes[1],
                                   }},
                               }})
        assert audition.status_code == 202, audition.text
        with SessionLocal() as db:
            queued = db.get(StudioGenerationJob, audition.json()["id"]).request_payload["previewSound"]
            layer, = queued["request"]["layers"]
            assert (layer["assetId"], layer["gainDb"], layer["offsetFrames"]) == (takes[1], -2, 3)
            assert [entry["frame"] for entry in queued["events"]] == [3]
        assert client.get(sound, headers=auth).json()["plan"]["layers"][0]["assetId"] == takes[0]

        direct = client.post(base + "/direction", headers={**auth, "Idempotency-Key": "fabricated-mix-clock"}, json={
            "expectedRevision": revision, "operation": "mix", "layers": [{"assetId": takes[0], "role": "voice"}],
            "timelineMix": {"durationFrames": 120, "timelineFingerprint": revised["basis"]["timelineFingerprint"]},
        })
        assert direct.status_code == 422, direct.text
        mixed = client.post(sound + "/render", headers={**auth, "Idempotency-Key": "native-sound-mix"},
                            json={"expectedRevision": revision})
        assert mixed.status_code == 202, mixed.text
        assert captured["clock"].duration_frames == 120
        assert captured["layers"] == {"voice": 3, "effects": 27}
        assert captured["assetMetadata"]["timelineMix"]["timelineFingerprint"] == revised["basis"]["timelineFingerprint"]

        timeline["tracks"][0]["cues"] = []
        removed = client.put(base + "/timeline", headers={**auth, "Idempotency-Key": "remove-title-issue"},
                             json={"expectedRevision": revision, "timeline": timeline})
        assert removed.status_code == 200, removed.text
        issue = client.get(sound, headers=auth).json()["events"][1]
        assert issue == {"layerIndex": 1, "markerId": "reveal", "frame": None, "issue": "anchor_missing"}
        blocked = client.post(sound + "/render", headers={**auth, "Idempotency-Key": "unresolved-event"},
                              json={"expectedRevision": removed.json()["revision"]})
        assert blocked.status_code == 409, blocked.text

        with SessionLocal() as db:
            db.get(LibraryAsset, takes[1]).object_metadata = {"rightsStatus": "restricted"}
            db.commit()
        after_revocation = client.get(sound, headers=auth).json()["voiceTakes"][0]
        assert after_revocation["targetLufs"] is None
        assert after_revocation["takes"][1]["issue"] == "audio_changed"


def test_mix_review_compares_stems_and_intersects_global_pauses(monkeypatch, tmp_path):
    logs = {
        "review-master": '{"input_i":"-17","input_tp":"-0.7"}',
        "review-pause-0": "mean_volume: -36.0 dB",
        "review-voice": "mean_volume: -22.0 dB",
        "review-music": "mean_volume: -24.0 dB",
    }
    inspected = {}

    def inspect(command, log, cancelled):
        assert command[-3:] == ["-f", "null", "-"]
        inspected[log.stem] = command[command.index("-af") + 1]
        return SimpleNamespace(read_text=lambda **_: logs[log.stem])

    monkeypatch.setattr(direction_media, "resolve_tool", lambda _: "ffmpeg")
    monkeypatch.setattr(direction_media, "media_command", inspect)
    result = direction_media.mix_review(
        tmp_path / "master.wav", tmp_path, 120, window=MixWindow(start_frame=30, end_frame=60),
        pauses=[{"startFrame": 20, "endFrame": 36}, {"startFrame": 64, "endFrame": 68}],
        stems={"voice": tmp_path / "voice.wav", "music": tmp_path / "music.wav"},
    )
    assert result["pauses"] == [{"startFrame": 30, "endFrame": 36, "meanDbfs": -36, "reviewBackground": True}]
    assert inspected["review-pause-0"] == "atrim=start_sample=0:end_sample=9600,volumedetect"
    assert result["possibleVoiceCompetition"] == ["music"]
    assert set(result["warnings"]) == {
        "master_peak_above_minus_1_dbtp", "audible_background_in_marked_pauses", "review_voice_against_background",
    }
