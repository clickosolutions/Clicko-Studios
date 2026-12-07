"""Real rendering and independent timeline interchange round trips."""

from io import BytesIO
import json
from zipfile import ZipFile
from xml.etree import ElementTree
import subprocess

import opentimelineio as otio
import httpx
from fastapi.testclient import TestClient
import pytest

from app.database import SessionLocal
from app.domain.studios.video_assembly import VideoAssembly
from app.models import BrandProfile, StudioGenerationJob
from app.providers.studios import assembly_ffmpeg
from app.providers.studios.timeline_ffmpeg import probe, tool
from app.services.studios.jobs import execute_job_once
from app.services.studios import video_direction
from app.studio_app import app
from test_clicko_studio_bridge import headers
from test_video_direction import project, submit
from test_video_timeline_real import command, setup


def test_transition_and_caption_ranges_cannot_exceed_available_frames():
    transition = {"kind": "dissolve", "durationFrames": 10}
    clips = [{"assetId": "one", "durationFrames": 11}, {"assetId": "two", "durationFrames": 11, "transition": transition}]
    plan = VideoAssembly.model_validate({"clips": clips, "captions": [{"startFrame": 10, "endFrame": 12, "text": "Agora"}]})
    assert plan.duration_frames == 12 and list(plan.clip_ranges()) == [(0, 11), (1, 12)]
    with pytest.raises(ValueError, match="assembly_first_clip_transition"):
        VideoAssembly.model_validate({"clips": list(reversed(clips))})
    with pytest.raises(ValueError, match="assembly_caption_range_invalid"):
        VideoAssembly.model_validate({"clips": clips, "captions": [{"startFrame": 10, "endFrame": 13, "text": "Agora"}]})

    source = VideoAssembly.model_validate({"clips": [{"assetId": "one", "durationFrames": 30},
                {"assetId": "two", "startFrame": 30, "durationFrames": 60, "transition": transition}]})
    cues = video_direction.caption_suggestions(source, 1, {"words": [{"startMs": 1000, "endMs": 1100, "text": "Antes"},
            {"startMs": 1200, "endMs": 1500, "text": "Agora"}, {"startMs": 1520, "endMs": 1800, "text": "sim"}]})
    assert cues == [{"startFrame": 26, "endFrame": 44, "text": "Agora sim"}]


def test_finished_mp4_and_editable_package(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    monkeypatch.setitem(assembly_ffmpeg.SIZES, "1:1", (360, 360))
    for name, color, length in (("a", "red", 1.2), ("b", "blue", 1.2), ("c", "black", 0.6)):
        command(["-f", "lavfi", "-i", f"color={color}:s=320x320:r=30:d={length}", "-c:v", "libx264", str(tmp_path / f"{name}.mp4")])
    command(["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2.6",
             "-af", "volume=0:enable='between(t,0.8,1.6)'", str(tmp_path / "mix.wav")])
    with TestClient(app) as client:
        doc, root = project(client, auth)
        with SessionLocal() as db:
            brand = db.query(BrandProfile).filter_by(workspace_id=doc["workspaceId"]).one()
            brand.primary_color = "#24AC54"
            db.commit()

        def upload(path, mime):
            response = client.post(root + "/assembly-materials/attach",
                                   headers={**auth, "Idempotency-Key": "upload-" + path.stem},
                                   data={"title": path.name}, files={"file": (path.name, path.read_bytes(), mime)})
            assert response.status_code == 201, response.text
            return response.json()

        a, b, black = [upload(tmp_path / f"{name}.mp4", "video/mp4")["asset"]["id"] for name in ("a", "b", "c")]
        mix = upload(tmp_path / "mix.wav", "audio/wav")
        plan = {
            "aspect": "1:1", "clips": [
                {"assetId": a, "durationFrames": 36},
                {"assetId": b, "durationFrames": 36, "transition": {"kind": "dissolve", "durationFrames": 12}},
                {"assetId": black, "durationFrames": 18},
            ],
            "audioAssetId": mix["asset"]["id"], "loudnessProfile": "social",
            "captions": [{"startFrame": 0, "endFrame": 20, "text": "Noção de tempo"}], "captionPosition": "lower",
        }
        commercial = client.post(root + "/assemblies", headers={**auth, "Idempotency-Key": "commercial-audio-unknown"},
                                 json={"expectedRevision": mix["document"]["revision"],
                                       "assembly": {**plan, "commercialAudio": True}})
        assert commercial.status_code == 422, commercial.text
        assert commercial.json()["detail"]["code"] == "direction_audio_rights_unverified"
        response = client.post(root + "/assemblies", headers={**auth, "Idempotency-Key": "finished-assembly"},
                               json={"expectedRevision": mix["document"]["revision"], "assembly": plan})
        assert response.status_code == 202, response.text
        job_id = response.json()["id"]
        with SessionLocal() as db:
            row = db.get(StudioGenerationJob, job_id)
            assert execute_job_once(db, row) == "succeeded", (row.error_code, row.error_message)
            result = row.result_payload
            assert row.request_payload["captionAccent"] == "#24AC54"
        quality = result["quality"]
        assert quality["status"] == "review"
        assert {issue["kind"] for issue in quality["intervals"]} >= {"black", "silence"}
        assert quality["loudness"]["passed"], quality
        content = client.get(f"/api/v1/assets/{result['assetId']}/content", headers=auth)
        video = tmp_path / "delivery.mp4"
        video.write_bytes(content.content)
        streams = probe(video)["streams"]
        assert int(streams[0]["nb_frames"]) == 78
        assert float(streams[1]["duration"]) == pytest.approx(2.6, abs=1 / 30)
        dip_sample = subprocess.check_output([
            tool("ffmpeg"), "-v", "error", "-i", str(video), "-vf",
            r"select=eq(n\,30),crop=2:2,format=rgb24", "-frames:v", "1", "-f", "rawvideo", "pipe:1",
        ])
        assert dip_sample[0] > 60 and dip_sample[2] > 60
        caption_sample = subprocess.check_output([
            tool("ffmpeg"), "-v", "error", "-i", str(video), "-vf",
            r"select=eq(n\,6),format=rgb24", "-frames:v", "1", "-f", "rawvideo", "pipe:1",
        ])
        assert sum(min(caption_sample[i:i + 3]) > 220 for i in range(0, len(caption_sample), 3)) > 100
        route = root + f"/assemblies/{job_id}/interchange"
        response = client.get(route, headers=auth)
        assert response.status_code == 200, response.text if response.status_code != 200 else ""
        assert client.get(route, headers=headers(module="create-video", client="foreign")).status_code == 404
        with ZipFile(BytesIO(response.content)) as bundle:
            otio_timeline = otio.adapters.read_from_string(bundle.read("sequencia.otio").decode(), adapter_name="otio_json")
            xml = bundle.read("sequencia.xml").decode()
            fcp_timeline = otio.adapters.read_from_string(xml, adapter_name="fcp_xml")
            for timeline in (otio_timeline, fcp_timeline):
                assert round(timeline.duration().rescaled_to(30).value) == 78
                clips = list(timeline.find_clips())
                assert len(clips) == 4
                assert all(clip.media_reference.target_url in bundle.namelist() for clip in clips)
            assert ElementTree.fromstring(xml).findtext(".//sequence/media/video/format/samplecharacteristics/width") == "360"
            assert "Noção de tempo" in bundle.read("legendas.srt").decode()
            assert "24AC54" in bundle.read("plano-clicko.json").decode()

        def upstream(request):
            call = json.loads(request.content)
            context = json.loads(call["messages"][0]["content"])
            assert context["finishing"]["transitions"] == ["dissolve", "dip_to_black"]
            assert context["lastQualityReview"]["videoAssetId"] == result["assetId"]
            assert context["lastQualityReview"]["status"] == "review"
            revised = {**plan, "clips": [plan["clips"][0], {**plan["clips"][1],
                       "transition": {"kind": "dip_to_black", "durationFrames": 12}}, plan["clips"][2]]}
            proposal = json.dumps({"assembly": revised, "cues": []})
            return httpx.Response(200, json={"content": [{"type": "text", "text": f"```json\n{proposal}\n```"}],
                                             "stop_reason": "end_turn", "usage": {"input_tokens": 20, "output_tokens": 10}})

        monkeypatch.setattr(video_direction, "credential", lambda *_: "simulated")
        original = httpx.Client
        monkeypatch.setattr(video_direction.httpx, "Client", lambda **_: original(transport=httpx.MockTransport(upstream)))
        latest = client.get(f"/api/v1/studios/v1/documents/{doc['documentId']}", headers=auth).json()
        revision = submit(client, auth, root, {"expectedRevision": latest["revision"], "operation": "claude", "phase": "cuts",
                          "direction": "Revise o acabamento e escolha a transição.", "assembly": plan}, "claude-finishing")
        receipt = next(row for row in client.get(root + "/direction", headers=auth).json()["items"] if row["id"] == revision)
        assert receipt["status"] == "succeeded", receipt
        proposal = receipt["result"]["proposedPlan"]["assembly"]
        assert proposal["clips"][1]["transition"]["kind"] == "dip_to_black"
        assert proposal["captions"] == plan["captions"]
        assert client.get(f"/api/v1/studios/v1/documents/{doc['documentId']}", headers=auth).json()["revision"] == latest["revision"]
