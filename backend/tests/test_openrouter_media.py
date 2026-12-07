"""No paid calls: discovery pricing and durable submission contracts."""

import json
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from test_video_direction import project
from test_video_timeline_real import command, create, setup

from app.config import get_settings
from app.database import SessionLocal
from app.models import StudioGenerationJob
from app.providers.studios.openrouter_media import OpenRouterMediaProvider
from app.routers.studio_openrouter_media import MediaRequest
from app.services.studios import openrouter_media as media
from app.services.studios import music_catalog, sound_generation, video_direction
from app.services.studios.external_policy import reserve_monthly
from app.studio_app import app

MODEL = {
    "id": "google/veo-3.1-fast",
    "supported_durations": [4, 6, 8],
    "supported_resolutions": ["720p"],
    "supported_aspect_ratios": ["16:9"],
    "pricing_skus": {"duration_seconds_without_audio_720p": "0.08"},
}


def request(**changes):
    return {
        "connectionId": "configured",
        "kind": "video",
        "model": MODEL["id"],
        "prompt": "A clear scene",
        "durationSeconds": 6,
        "productionId": "test-production",
        "maxCostUsd": 0.9,
        **changes,
    }


def test_discovered_prices_fail_closed():
    assert media.estimate(MediaRequest.model_validate(request()), MODEL) == 0.48
    with pytest.raises(ValueError, match="pricing_unsupported"):
        media.estimate(MediaRequest.model_validate(request()), {**MODEL, "pricing_skus": {"video_tokens": "0.1"}})
    with pytest.raises(ValueError, match="duration_unsupported"):
        media.estimate(MediaRequest.model_validate(request(durationSeconds=5)), MODEL)


def test_sound_generation_quote_budget_and_idempotency(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    sample = tmp_path / "effect.mp3"
    command(["-f", "lavfi", "-i", "sine=frequency=700:duration=0.5", str(sample)])
    posts = []

    def answer(secret, data):
        posts.append(data.prompt)
        if data.prompt == "Resposta perdida":
            raise httpx.ReadTimeout("simulated")
        return sample.read_bytes(), "response_received", "fixture-effect", 80

    monkeypatch.setattr(sound_generation, "submit_sound", answer)
    settings = get_settings()
    for name in ("studio_external_monthly_budget_usd", "studio_external_workspace_monthly_budget_usd",
                 "studio_external_user_monthly_budget_usd"):
        monkeypatch.setattr(settings, name, 5)
    monkeypatch.setattr(settings, "studio_external_model_monthly_budgets", {sound_generation.MODEL: 5})
    with TestClient(app) as client:
        doc, root = project(client, auth)
        base = root + "/direction/sound-generation"
        assert client.get(base + "/quote", headers=auth, params={"duration_seconds": 2}).json()["available"] is False
        monkeypatch.setattr(settings, "studio_elevenlabs_sound_workspaces", [doc["workspaceId"]])
        monkeypatch.setattr(settings, "studio_elevenlabs_sound_key", SecretStr("fixture"))
        monkeypatch.setattr(settings, "studio_elevenlabs_sound_max_usd_per_credit", 0.001)
        quoted = client.get(base + "/quote", headers=auth, params={"duration_seconds": 2}).json()
        assert quoted["maxCostMicrousd"] == 200_000 and not posts
        body = {"prompt": "Confirmação por sino", "durationSeconds": 2, "maxCostMicrousd": 200_000}
        headers = lambda key: {**auth, "Idempotency-Key": key}
        assert client.post(base, headers=headers("sfx-unbudgeted"), json=body).status_code == 409
        cap = client.put(root + "/direction/production-budget", headers=auth,
                         json={"expectedRevision": doc["revision"], "capMicrousd": 450_000})
        assert cap.status_code == 200, cap.text
        lost_body = {**body, "prompt": "Resposta perdida"}
        lost = client.post(base, headers=headers("sfx-lost"), json=lost_body).json()
        assert lost["requiresReconciliation"]
        assert client.post(base, headers=headers("sfx-lost"), json=lost_body).json()["id"] == lost["id"]
        done = client.post(base, headers=headers("sfx-success"), json=body).json()
        assert done["status"] == "succeeded" and done["assetId"], done
        assert client.post(base, headers=headers("sfx-success"), json=body).json()["assetId"] == done["assetId"]
        denied = client.post(base, headers=headers("sfx-exhausted"), json=body)
        assert denied.status_code == 409 and denied.json()["detail"]["code"] == "production_budget_exhausted"
    assert posts == ["Resposta perdida", "Confirmação por sino"]


def test_music_dispatch_within_shared_budget(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    sample = tmp_path / "music.mp3"
    command(["-f", "lavfi", "-i", "sine=frequency=420:duration=3", str(sample)])
    posts = []

    def send(request):
        assert str(request.url) == sound_generation.MUSIC_URL + "?output_format=mp3_44100_128"
        assert request.headers["xi-api-key"] == "fixture"
        posts.append(json.loads(request.content))
        return httpx.Response(200, headers={"Content-Type": "audio/mpeg", "song-id": "fixture-song"},
                              content=sample.read_bytes())

    mock_client = httpx.Client(transport=httpx.MockTransport(send))
    monkeypatch.setattr(sound_generation.httpx, "Client", lambda **kwargs: mock_client)
    settings = get_settings()
    for name in ("studio_external_monthly_budget_usd", "studio_external_workspace_monthly_budget_usd",
                 "studio_external_user_monthly_budget_usd"):
        monkeypatch.setattr(settings, name, 5)
    monkeypatch.setattr(settings, "studio_external_model_monthly_budgets", {sound_generation.MUSIC_MODEL: 5})
    with TestClient(app) as client:
        doc, root = project(client, auth)
        base = root + "/direction/sound-generation"
        monkeypatch.setattr(settings, "studio_elevenlabs_sound_workspaces", [doc["workspaceId"]])
        monkeypatch.setattr(settings, "studio_elevenlabs_sound_key", SecretStr("fixture"))
        monkeypatch.setattr(settings, "studio_elevenlabs_music_max_usd_per_minute", 0.25)
        assert client.get(base + "/quote", headers=auth, params={"duration_seconds": 61, "kind": "music"}).json()[
            "maxCostMicrousd"] == 500_000
        assert client.put(root + "/direction/production-budget", headers=auth,
                          json={"expectedRevision": doc["revision"], "capMicrousd": 300_000}).status_code == 200
        body = {"kind": "music", "prompt": "Pulsação discreta sob uma pausa", "durationSeconds": 3,
                "maxCostMicrousd": 250_000}
        headers = {**auth, "Idempotency-Key": "music-success"}
        assert client.post(base, headers=headers, json={**body, "loop": True}).status_code == 422
        done = client.post(base, headers=headers, json=body).json()
        assert done["status"] == "succeeded" and done["assetId"], done
        assert client.post(base, headers=headers, json=body).json()["id"] == done["id"]
        denied = client.post(base, headers={**auth, "Idempotency-Key": "music-denied"}, json=body)
        assert denied.status_code == 409 and denied.json()["detail"]["code"] == "production_budget_exhausted"
    assert posts == [{"model_id": "music_v1", "prompt": body["prompt"], "force_instrumental": True,
                      "music_length_ms": 3000}]


def test_professional_catalog_keeps_tracks_unlicensed(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)

    def answer(request):
        assert request.url.params["prolicensing"] == "true"
        assert request.url.params["vocalinstrumental"] == "instrumental"
        return httpx.Response(200, json={"headers": {"status": "success"}, "results": [
            {"id": "42", "name": "Pulso", "artist_name": "Artista", "duration": 57,
             "audio": "https://prod-1.storage.jamendo.com/?trackid=42", "audiodownload_allowed": True},
            {"id": "43", "audio": "https://untrusted.example/yo.mp3"},
            {"id": "../wrong"},
        ]})

    mock_client = httpx.Client(transport=httpx.MockTransport(answer))
    monkeypatch.setattr(music_catalog.httpx, "Client", lambda **kwargs: mock_client)
    settings = get_settings()
    with TestClient(app) as client:
        doc, root = project(client, auth)
        base = root + "/direction/licensed-music"
        params = {"query": "pulso"}
        assert client.get(base, headers=auth, params=params).json() == {"available": False, "items": []}
        monkeypatch.setattr(settings, "studio_jamendo_workspaces", [doc["workspaceId"]])
        monkeypatch.setattr(settings, "studio_jamendo_client_id", SecretStr("fixture"))
        catalog = client.get(base, headers=auth, params=params).json()
        assert catalog["available"] and len(catalog["items"]) == 2
        first, second = catalog["items"]
        assert first["rightsStatus"] == "license_required" and first["durationMs"] == 57_000
        assert first["previewUrl"] and second["previewUrl"] is None


def test_transport_never_retries_unknown_submission():
    seen = []

    def handler(req):
        seen.append(str(req.url))
        raise httpx.ReadTimeout("lost acknowledgement")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        adapter = OpenRouterMediaProvider("secret", client)
        with pytest.raises(ValueError, match="outcome_unknown"):
            adapter.request("POST", "/videos", {"model": "selected"})
    assert seen == ["https://openrouter.ai/api/v1/videos"]
    with pytest.raises(ValueError, match="invalid_job_id"):
        adapter.job_path("../another-origin")


def test_submit_replay_production_budget(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    posts = []

    class Adapter:
        def models(self):
            return [MODEL], []

        def balance(self):
            return 3.37

        def request(self, method, path, body=None):
            posts.append(body)
            return {"id": "provider-job-123", "status": "pending"}

        job_path = staticmethod(OpenRouterMediaProvider.job_path)

    monkeypatch.setattr(media, "provider", lambda *args: (SimpleNamespace(id="configured"), Adapter()))
    for setting in [
        "studio_external_monthly_budget_usd",
        "studio_external_workspace_monthly_budget_usd",
        "studio_external_user_monthly_budget_usd",
    ]:
        monkeypatch.setattr(get_settings(), setting, 5)
    monkeypatch.setattr(get_settings(), "studio_external_model_monthly_budgets", {MODEL["id"]: 5})
    with TestClient(app) as client:
        _, doc = create(client, auth)
        path = f"/api/v1/studios/v1/video/documents/{doc['documentId']}/openrouter-media"
        first = client.post(path, headers={**auth, "Idempotency-Key": "submission-001"}, json=request())
        assert first.status_code == 202, first.text
        replay = client.post(path, headers={**auth, "Idempotency-Key": "submission-001"}, json=request())
        assert replay.json()["id"] == first.json()["id"]
        assert len(posts) == 1
        conflict = client.post(
            path, headers={**auth, "Idempotency-Key": "submission-001"}, json=request(prompt="changed")
        )
        assert conflict.status_code == 409
        exhausted = client.post(path, headers={**auth, "Idempotency-Key": "submission-002"}, json=request())
        assert exhausted.status_code == 409, exhausted.text
        assert exhausted.json()["detail"]["code"] == "openrouter_media_production_budget_exceeded"
        raised = client.post(path, headers={**auth, "Idempotency-Key": "submission-003"}, json=request(maxCostUsd=5))
        assert raised.status_code == 409
        assert len(posts) == 1


def test_document_budget_counts_external_holds_before_claude_submission(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    sent = []
    pending = Event()
    release = Event()

    class Adapter:
        def models(self):
            return [MODEL], []

        def balance(self):
            return 3.37

        def request(self, method, path, body=None):
            sent.append(body)
            pending.set()
            assert release.wait(timeout=10)
            return {"id": "provider-job-123", "status": "pending"}

        job_path = staticmethod(OpenRouterMediaProvider.job_path)

    monkeypatch.setattr(media, "provider", lambda *args: (SimpleNamespace(id="configured"), Adapter()))
    monkeypatch.setattr(video_direction, "credential", lambda *args: "simulated")
    for name in ("studio_external_monthly_budget_usd", "studio_external_workspace_monthly_budget_usd",
                 "studio_external_user_monthly_budget_usd"):
        monkeypatch.setattr(get_settings(), name, 5)
    monkeypatch.setattr(get_settings(), "studio_external_model_monthly_budgets", {MODEL["id"]: 5})
    with TestClient(app) as client:
        doc, root = project(client, auth)
        capped = client.put(root + "/direction/production-budget", headers=auth,
                            json={"expectedRevision": doc["revision"], "capMicrousd": 500000})
        assert capped.status_code == 200, capped.text
        with ThreadPoolExecutor(max_workers=1) as queue:
            submission = queue.submit(client.post, root + "/openrouter-media",
                                      headers={**auth, "Idempotency-Key": "combined-media-1"}, json=request())
            try:
                assert pending.wait(timeout=10)
                direction = client.post(root + "/direction", headers={**auth, "Idempotency-Key": "combined-claude-1"},
                                        json={"expectedRevision": capped.json()["revision"],
                                              "operation": "claude", "phase": "sound"})
                assert direction.json()["detail"]["code"] == "production_budget_exhausted", direction.text
            finally:
                release.set()
            submitted = submission.result(timeout=10)
        assert submitted.status_code == 202, submitted.text
        assert len(sent) == 1


def test_shared_external_policy_counts_other_job_types_and_can_recheck_its_own_hold(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    settings = get_settings()
    for name in ("studio_external_monthly_budget_usd", "studio_external_workspace_monthly_budget_usd",
                 "studio_external_user_monthly_budget_usd"):
        monkeypatch.setattr(settings, name, 5)
    monkeypatch.setattr(settings, "studio_external_model_monthly_budgets", {MODEL["id"]: 5})
    with TestClient(app) as client:
        doc, root = project(client, auth)
        result = client.put(root + "/direction/production-budget", headers=auth,
                            json={"expectedRevision": doc["revision"], "capMicrousd": 2_000_000})
        assert result.status_code == 200, result.text
        shared = {
            "workspace_id": doc["workspaceId"], "document_id": doc["documentId"], "payload_hash": "a" * 64,
            "correlation_id": "hold-test", "request_payload": {"model": MODEL["id"]},
        }
        with SessionLocal() as db:
            first = StudioGenerationJob(**shared, provider="google.gemini-editing", job_type="editing_gemini",
                                        idempotency_key="hold-first")
            db.add(first)
            db.flush()
            reserve_monthly(db, first, 1.5, settings)
            db.commit()
            reserve_monthly(db, first, 1.5, settings)
            db.commit()
            second = StudioGenerationJob(**shared, provider="llm.anthropic", job_type="agent_plan",
                                         idempotency_key="hold-second")
            db.add(second)
            with pytest.raises(ValueError, match="production_budget_exhausted"):
                reserve_monthly(db, second, 1.5, settings)
            db.rollback()
        budget = client.get(root + "/direction", headers=auth).json()["productionBudget"]
        assert budget == {"capMicrousd": 2_000_000, "committedMicrousd": 1_500_000, "remainingMicrousd": 500_000}


def test_unknown_submission_is_not_repeated_on_retry(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    calls = []

    class Adapter:
        def models(self):
            return [MODEL], []

        def balance(self):
            return 3.37

        def request(self, *args):
            calls.append(args)
            raise ValueError("openrouter_media_transport_outcome_unknown")

    monkeypatch.setattr(media, "provider", lambda *args: (SimpleNamespace(id="configured"), Adapter()))
    for setting in [
        "studio_external_monthly_budget_usd",
        "studio_external_workspace_monthly_budget_usd",
        "studio_external_user_monthly_budget_usd",
    ]:
        monkeypatch.setattr(get_settings(), setting, 5)
    monkeypatch.setattr(get_settings(), "studio_external_model_monthly_budgets", {MODEL["id"]: 5})
    with TestClient(app) as client:
        _, doc = create(client, auth)
        path = f"/api/v1/studios/v1/video/documents/{doc['documentId']}/openrouter-media"
        first = client.post(path, headers={**auth, "Idempotency-Key": "unknown-submit-001"}, json=request())
        assert first.status_code == 422
        detail = first.json()["detail"]
        assert detail["requiresReconciliation"] and not detail["canDiscardPending"] and detail["jobId"]
        replay = client.post(path, headers={**auth, "Idempotency-Key": "unknown-submit-001"}, json=request())
        assert replay.json()["requiresReconciliation"]
        assert replay.json()["id"] == detail["jobId"]
        assert len(calls) == 1


def test_speech_is_imported_once_and_attached_to_document(monkeypatch, tmp_path):
    from app.providers.studios import timeline_ffmpeg

    auth = setup(monkeypatch, tmp_path)
    speech_model = {
        "id": "microsoft/mai-voice-2.1-flash",
        "supported_voices": ["pt-BR-Luana"],
        "pricing": {"prompt": "0.000015"},
    }
    calls = []

    class Adapter:
        def models(self):
            return [], [speech_model]

        def balance(self):
            return 3.37

        def request(self, *args, **kwargs):
            calls.append(args)
            return b"mock-audio-boundary", "generation-speech-123"

    monkeypatch.setattr(media, "provider", lambda *args: (SimpleNamespace(id="configured"), Adapter()))
    monkeypatch.setattr(
        timeline_ffmpeg, "probe", lambda path: {"streams": [{"codec_type": "audio"}], "format": {"duration": "4.2"}}
    )
    for setting in [
        "studio_external_monthly_budget_usd",
        "studio_external_workspace_monthly_budget_usd",
        "studio_external_user_monthly_budget_usd",
    ]:
        monkeypatch.setattr(get_settings(), setting, 5)
    monkeypatch.setattr(get_settings(), "studio_external_model_monthly_budgets", {speech_model["id"]: 5})
    with TestClient(app) as client:
        _, doc = create(client, auth)
        path = f"/api/v1/studios/v1/video/documents/{doc['documentId']}/openrouter-media"
        body = request(kind="speech", model=speech_model["id"], text="Uma ideia ganha vida.", voice="pt-BR-Luana")
        first = client.post(path, headers={**auth, "Idempotency-Key": "speech-submit-001"}, json=body)
        assert first.status_code == 202, first.text
        result = first.json()
        assert result["status"] == "succeeded" and result["assetId"]
        replay = client.post(path, headers={**auth, "Idempotency-Key": "speech-submit-001"}, json=body)
        assert replay.json()["assetId"] == result["assetId"] and len(calls) == 1
        updated = client.get(f"/api/v1/studios/v1/documents/{doc['documentId']}", headers=auth).json()
        assert updated["revision"] == doc["revision"] + 1
        assert any(a["id"] == result["assetId"] for a in updated["assets"])
