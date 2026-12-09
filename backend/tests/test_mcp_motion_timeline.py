"""Acceptance of the motion timeline with a simulated renderer and no playable media."""

from copy import deepcopy

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.domain.studios.contracts import CreativeDocumentV1, MediaTimelineV1
from app.domain.studios.timeline_editor import TimelinePreview
from app.models import LibraryAsset, StudioGenerationJob
from app.providers.studios import timeline_ffmpeg
from app.services.studios import timeline_editor
from app.services.studios.timeline_markers import align_items
from app.studio_app import app
from test_clicko_studio_bridge import headers
from test_video_frontend_contract import draft
from test_video_timeline_real import setup


def keyed(auth, key):
    return {**auth, "Idempotency-Key": key}


def motion_timeline(start=180):
    return {
        "durationFrames": 450,
        "frameRate": {"numerator": 30, "denominator": 1},
        "tracks": [
            {"id": "titles", "kind": "caption", "cues": [
                {"id": "early", "text": "Antes", "timeline": {"startFrame": 4, "durationFrames": 30}},
                {"id": "main", "text": "Pagamento", "timeline": {"startFrame": start, "durationFrames": 70},
                 "keyframes": [{"property": "x", "frame": 14, "value": 120}]},
                {"id": "focus", "text": "Prova", "timeline": {
                    "startFrame": start + 7, "durationFrames": 12, "eventId": "resolve", "eventOffsetFrames": 2}},
            ]},
            {"id": "editorial", "kind": "marker", "markers": [
                {"id": "resolve", "frame": start + 5, "label": "Prova visível", "itemId": "main", "itemFrame": 5},
            ]},
        ],
    }


def new_document(client, auth):
    workspace = client.get("/api/v1/studios/v1/bridge/session", headers=auth).json()["workspace"]["id"]
    body = draft(workspace)
    body["composition"]["narrative"] = {"editingMode": "motion", "assemblyEngine": "moneyprinterturbo"}
    response = client.post("/api/v1/studios/v1/documents", headers=auth, json=body)
    assert response.status_code == 201, response.text
    return response.json()


def complete(job_id, cancelled=lambda: False):
    with SessionLocal() as db:
        job = db.get(StudioGenerationJob, job_id)
        result = timeline_editor.execute(db, job, lambda _: None, cancelled)
        job.result_payload = result
        job.status = "cancelled" if result.get("cancelled") else "succeeded"
        db.commit()
        return result


def test_compiler_preserves_source_clock_and_selects_only_preview_interval(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    with TestClient(app) as client:
        payload = new_document(client, auth)
    payload["composition"]["mediaTimeline"] = motion_timeline()
    contract = CreativeDocumentV1.model_validate(payload)
    names = []
    monkeypatch.setattr(timeline_ffmpeg, "title_png", lambda cue, *_: names.append(cue.id))
    monkeypatch.setattr(timeline_ffmpeg, "capability", lambda: {
        "available": True, "encoder": "mock", "filterScriptOption": "-filter_complex_script",
    })
    preview = TimelinePreview(start_frame=180, end_frame=240)
    args, _ = timeline_ffmpeg.compile_plan(contract, {}, tmp_path, {}, preview=preview)
    filters = (tmp_path / "timeline.filter").read_text("utf-8")
    assert names == ["main", "focus"]
    assert "d=2,setpts=PTS+180,format=rgba[base]" in filters
    assert "gte(n+180,180)*lt(n+180,250)" in filters
    assert "alimiter=limit=0.95:level=0:latency=1" in filters
    assert "trim=end_frame=60,setpts=PTS-STARTPTS,scale=540:960" in filters
    assert "atrim=start_sample=48000:end_sample=144000" in filters
    assert args[args.index("-t") + 1] == "2"


def test_anchors_follow_chain_and_flag_cycles():
    payload = motion_timeline(start=184)
    payload["tracks"][0]["cues"][2]["timeline"]["startFrame"] = 187
    timeline, issues = align_items(MediaTimelineV1.model_validate(payload))
    assert not issues
    assert timeline.tracks[0].cues[2].timeline.start_frame == 191
    payload["tracks"][1]["markers"][0].update(itemId="focus", itemFrame=0)
    timeline, issues = align_items(MediaTimelineV1.model_validate(payload))
    assert timeline.tracks[0].cues[2].timeline.start_frame == 187
    assert issues[0]["itemId"] == "focus"


def test_motion_cannot_bind_another_projects_asset_in_same_workspace(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    with TestClient(app) as client:
        project = new_document(client, auth)
        workspace = project["workspaceId"]
        with SessionLocal() as db:
            asset = LibraryAsset(id="workspace-unlinked", workspace_id=workspace, title="Outra produção",
                                 asset_type="video", media_type="video/mp4", size_bytes=17,
                                 storage_key=f"{workspace}/fixtures/unlinked", checksum_sha256="1" * 64)
            db.add(asset)
            db.commit()
        timeline = motion_timeline()
        timeline["tracks"].append({"id": "footage", "kind": "video", "clips": [
            {"id": "clip", "assetId": "workspace-unlinked",
             "timeline": {"startFrame": 0, "durationFrames": 60}},
        ]})
        path = f"/api/v1/studios/v1/video/documents/{project['documentId']}/timeline"
        result = client.put(path, headers=keyed(auth, "unlinked-material"),
                            json={"expectedRevision": 1, "timeline": timeline})
        assert result.status_code == 422
        assert result.json()["detail"]["code"] == "timeline_asset_not_in_project"
        assert client.get(path, headers=auth).json()["revision"] == 1


def test_timeline_revision_ab_promotion_restore_cache_and_report(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    monkeypatch.setattr(timeline_ffmpeg, "capability", lambda: {"available": True, "version": "mock"})
    launches = []

    def fake_render(contract, paths, directory, media_info, cancelled, *, preview):
        title = contract.composition.media_timeline.tracks[0].cues[1]
        launches.append((title.text, title.timeline.start_frame, preview.start_frame))
        fake = directory / "mock-output"
        fake.write_bytes(b"fixture, not a video")
        return fake, {"durationSeconds": 2, "frameRate": 30, "width": 540, "height": 960}

    monkeypatch.setattr(timeline_ffmpeg, "render", fake_render)
    with TestClient(app) as client:
        document = new_document(client, auth)
        path = f"/api/v1/studios/v1/video/documents/{document['documentId']}"
        timeline = path + "/timeline"
        get = lambda: client.get(timeline, headers=auth).json()
        assert get()["mode"] == "motion"
        saved = client.put(timeline, headers=keyed(auth, "timeline-setup"),
                           json={"expectedRevision": 1, "timeline": motion_timeline()})
        assert saved.status_code == 200, saved.text
        assert get()["events"]["resolve"]["frame"] == 185

        base = {"expectedRevision": 2, "preview": {"startFrame": 180, "endFrame": 240}}
        variant = deepcopy(base)
        variant["preview"]["changes"] = [
            {"trackId": "titles", "itemId": "main", "changes": {"text": "Compra",
                                                               "timeline": {"startFrame": 184}}},
        ]

        def submit(key, payload):
            response = client.post(path + "/render-jobs", headers=keyed(auth, key), json=payload)
            assert response.status_code == 202, response.text
            return response.json()["id"]

        a, b = submit("preview-a", base), submit("preview-b", variant)
        assert submit("preview-b", variant) == b
        assert client.post(path + "/render-jobs", headers=keyed(auth, "preview-b"), json=base).status_code == 409
        assert complete(a)["preview"] == base["preview"]
        result = complete(b)
        assert get()["revision"] == 2
        assert get()["timeline"]["tracks"][0]["cues"][1]["text"] == "Pagamento"
        assert any(asset["origin"] == "preview" for asset in get()["materials"])
        assert client.get("/api/v1/studios/v1/documents/" + document["documentId"], headers=auth).json()["exports"] == []

        repeated = submit("preview-b-repeat", variant)
        assert complete(repeated)["assetId"] == result["assetId"]
        assert launches == [("Pagamento", 180, 180), ("Compra", 184, 180)]
        assert complete(submit("preview-abandoned", base), lambda: True).get("cancelled") is True
        assert get()["revision"] == 2
        assert client.get(timeline, headers=headers(module="create-video", client="foreign-edit")).status_code == 404

        promotion = {"expectedRevision": 2, "previewJobId": b}
        response = client.put(timeline, headers=keyed(auth, "promote-b"), json=promotion)
        assert response.status_code == 200, response.text
        assert get()["events"]["resolve"]["frame"] == 189
        assert get()["timeline"]["tracks"][0]["cues"][2]["timeline"]["startFrame"] == 191
        assert client.put(timeline, headers=keyed(auth, "promote-b"), json=promotion).json()["revision"] == 3
        assert client.put(timeline, headers=keyed(auth, "promote-stale"), json=promotion).status_code == 409
        assert client.put(timeline, headers=keyed(auth, "promote-cancelled"),
                          json={"expectedRevision": 3, "previewJobId": submit(
                              "never-finished", {"expectedRevision": 3, "preview": base["preview"]}
                          )}).status_code == 422

        review = {"revision": 2, "startFrame": 181, "endFrame": 233, "reviewer": "p1",
                  "topic": "Conversão", "change": "Compra", "proof": "O comprovante",
                  "understood": True, "recognizedProof": True, "renderJobId": b,
                  "syncMeasurements": [{"markerId": "resolve", "layer": "audio",
                                        "expectedFrame": 191, "observedFrame": 192}]}
        report = timeline + "/report"
        receipt = client.post(report, headers=keyed(auth, "review-b"), json=review)
        assert receipt.status_code == 200, receipt.text
        assert client.post(report, headers=keyed(auth, "review-b"), json=review).json() == receipt.json()
        assert client.post(report, headers=keyed(auth, "review-b"),
                           json={**review, "change": "outro"}).status_code == 409
        audit = client.get(report, headers=auth).json()
        assert audit["editorialStatus"] == "recorded"
        assert audit["editorialResults"][0]["understoodAndRecognizedProof"] == 1
        assert audit["syncMeasurements"][0]["deltaFrames"] == 1
        assert audit["syncMeasurements"][0]["withinOneFrame"] is True
        assert audit["observations"][0]["renderJobId"] == b
        assert any(row["cacheHit"] for row in audit["technical"])
        assert audit["previewQueue"]["p95Seconds"] is None
        assert client.get(report, headers=auth, params={"revision": 3}).json()["editorialStatus"] == "pending"
        assert client.get(report, headers=auth, params={"revision": 2}).json()["editorialStatus"] == "recorded"

        restored = client.put(timeline, headers=keyed(auth, "restore-a"),
                              json={"expectedRevision": 3, "restoreRevision": 2})
        assert restored.status_code == 200, restored.text
        assert get()["events"]["resolve"]["frame"] == 185
        assert get()["revision"] == 4
        adjusted = client.put(timeline, headers=keyed(auth, "native-point-edit"),
                              json={"expectedRevision": 4, "changes": variant["preview"]["changes"]})
        assert adjusted.status_code == 200, adjusted.text
        assert get()["events"]["resolve"]["frame"] == 189
        assert get()["revision"] == 5
