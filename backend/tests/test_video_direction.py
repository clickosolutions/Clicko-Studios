"""Direction reviews through the normal API, including a simulated Claude tool call."""

import hashlib
import json
import subprocess
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.database import SessionLocal
from app.domain.studios.contracts import AssetReferenceV1
from app.domain.studios.scene_cards import AssemblyDraft, SaveSceneReview, SaveSceneShot, SceneCard, SceneCards, SceneEvidence, SceneExternalReference
from app.models import CreativeDocument, LibraryAsset
from app.providers.studios import assembly_ffmpeg
from app.providers.studios.timeline_ffmpeg import probe, tool
from app.services.studios import scene_positions, scene_reference_intake, scene_reference_search, video_direction
from app.services.studios.compatibility import persist_contract, record_to_contract
from app.services.studios.video_repertoire import lookup_catalog, read_card, search_sound_guides
from app.studio_app import app
from test_clicko_studio_bridge import headers
from test_video_frontend_contract import draft
from test_video_timeline_real import command, setup


def project(client, auth, *, editing_mode=None):
    ws = client.get("/api/v1/studios/v1/bridge/session", headers=auth).json()["workspace"]["id"]
    body = draft(ws)
    body["composition"]["narrative"] = {"assemblyEngine": "moneyprinterturbo"}
    if editing_mode is not None:
        body["composition"]["narrative"]["editingMode"] = editing_mode
    response = client.post("/api/v1/studios/v1/documents", headers=auth, json=body)
    assert response.status_code == 201, response.text
    doc = response.json()
    root = f"/api/v1/studios/v1/video/documents/{doc['documentId']}"
    return doc, root


def upload(client, auth, doc, root, path, mime):
    upload = client.post(root + "/assembly-materials", headers=auth, data={"title": path.name},
                         files={"file": (path.name, path.read_bytes(), mime)})
    assert upload.status_code == 201, upload.text
    item = upload.json()
    doc["assets"].append({"id": item["id"], "mediaType": mime, "checksum": item["checksumSha256"],
                          "origin": "workspace", "rightsStatus": "unknown", "provenance": {}})
    response = client.put("/api/v1/studios/v1/documents/" + doc["documentId"], headers=auth,
                          json={"expectedRevision": doc["revision"], "document": doc})
    assert response.status_code == 200, response.text
    return item["id"], response.json()


def submit(client, auth, root, request, key):
    response = client.post(root + "/direction", json=request, headers={**auth, "Idempotency-Key": key})
    assert response.status_code == 202, response.text
    return response.json()["id"]


def test_sound_repertoire_recovers_relevant_guides():
    corpus = Path(__file__).resolve().parents[2] / "benchmarks/studios/editing/sound-repertoire-pt-br.v1.json"
    samples = json.loads(corpus.read_text(encoding="utf-8"))
    hits = [item for item in samples["queries"]
            if item["expected"] in {guide["id"] for guide in search_sound_guides(item["query"])}]
    assert len(hits) >= 10
    assert all(not search_sound_guides(query) for query in samples["gaps"])
    cards = [card for key, card in lookup_catalog().items() if key.startswith("som/")]
    assert len(cards) == 24
    assert all(card["source"] and "## Como revisar" in card["text"] for card in cards)


def test_licensed_music_is_only_available_to_its_project(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    sample = tmp_path / "licensed.wav"
    command(["-f", "lavfi", "-i", "sine=frequency=420:duration=0.3", str(sample)])
    with TestClient(app) as client:
        doc, root = project(client, auth)
        other, other_root = project(client, auth)
        metadata = {"kind": "music", "sourceUrl": "https://licensing.jamendo.com/",
                    "usageEvidence": "Comprovante de teste", "licensedDocumentId": doc["documentId"]}

        def register(title, info):
            result = client.post("/api/v1/studios/v1/editing/resources/upload", headers=auth,
                                 data={"workspace_id": doc["workspaceId"], "metadata": json.dumps(info), "title": title},
                                 files={"file": (sample.name, sample.read_bytes(), "audio/wav")})
            assert result.status_code == 200, result.text
            return result.json()["id"]

        licensed = register("Trilha licenciada", metadata)
        assert register("Trilha licenciada", metadata) == licensed
        segment = "/direction/sound-materials"
        denied = client.put(f"{other_root}{segment}/{licensed}", headers=auth, json={"expectedRevision": other["revision"]})
        assert denied.status_code == 409
        assert not client.get(f"{other_root}{segment}", headers=auth, params={"query": "licenciada"}).json()["items"]
        linked = client.put(f"{root}{segment}/{licensed}", headers=auth, json={"expectedRevision": doc["revision"]})
        assert linked.status_code == 200, linked.text
        expired = register("Trilha expirada", {**metadata, "licenseExpiresOn": "2000-01-01"})
        assert client.put(f"{root}{segment}/{expired}", headers=auth,
                          json={"expectedRevision": linked.json()["revision"]}).status_code == 409


def test_sound_material_search_and_scene_plan(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    with TestClient(app) as client:
        doc, root = project(client, auth)
        url = root + "/direction"
        titles = ("ambiente chuva", "trilha pulso", "locução marca", "clique interface", "água filtro",
                  "ambiente sala", "sino versão", "passos café", "folhas vento", "tecla confirmação",
                  "ônibus rua", "tilintar xícara")
        ids = {}
        with SessionLocal() as db:
            for title in titles:
                identifier = str(uuid4())
                ids[title] = identifier
                db.add(LibraryAsset(id=identifier, workspace_id=doc["workspaceId"], title=title,
                    asset_type="audio", media_type="audio/wav", storage_key=f"test/{identifier}.wav",
                    checksum_sha256="0" * 64, object_metadata={"editingResource": {"usageEvidence": "licença de ensaio"}}))
            db.commit()
        for title in titles:
            result = client.get(url + "/sound-materials", params={"query": title}, headers=auth)
            assert result.json()["items"][0]["assetId"] == ids[title]
        for title in ("microtonal", "motor diesel", "trator", "golfinho"):
            assert client.get(url + "/sound-materials", params={"query": title}, headers=auth).json()["items"] == []
        attached = client.put(url + f"/sound-materials/{ids['ambiente chuva']}", headers=auth,
                              json={"expectedRevision": doc["revision"]})
        assert attached.status_code == 200, attached.text
        card_id = str(uuid4())
        saved = client.put(url + "/scene-cards", headers=auth, json={
            "expectedRevision": attached.json()["revision"], "card": {"id": card_id, "title": "Som fora de quadro"},
        })
        sound_url = url + f"/scene-cards/{card_id}/sound"
        plan = {"intent": "fonte distante fora de quadro", "focus": "ambiente",
                "layers": [{"assetId": ids["ambiente chuva"], "role": "ambience", "purpose": "Estabelecer o lugar"}]}
        sound = client.put(sound_url, headers=auth, json={"expectedRevision": saved.json()["revision"], "plan": plan})
        assert sound.status_code == 200, sound.text
        context = client.get(sound_url, headers=auth).json()
        assert not context["stale"] and context["plan"]["layers"][0]["assetId"] == ids["ambiente chuva"]
        assert context["suggestedGuides"][0]["id"] == "som/zone-ambiente-fora-de-quadro"


def test_scene_sound_render_tracks_the_source_gesture_and_restores_the_previous_plan(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    cut, sound = tmp_path / "cut.mp4", tmp_path / "gesture.wav"
    command(["-f", "lavfi", "-i", "color=red:size=192x192:rate=30:duration=6",
             "-c:v", "libx264", "-threads", "2", str(cut)])
    command(["-f", "lavfi", "-i", "sine=frequency=880:sample_rate=48000:duration=0.2", str(sound)])
    with TestClient(app) as client:
        doc, root = project(client, auth)
        video, doc = upload(client, auth, doc, root, cut, "video/mp4")
        audio, doc = upload(client, auth, doc, root, sound, "audio/wav")
        card_id = str(uuid4())
        saved = client.put(root + "/direction/scene-cards", headers=auth, json={
            "expectedRevision": doc["revision"], "card": {"id": card_id, "title": "Volta à proposta",
                                                           "evidence": {"assetId": video, "startMs": 1000, "endMs": 2000}},
        })
        assert saved.status_code == 200, saved.text
        doc = saved.json()
        first = {"assetId": video, "startFrame": 30, "durationFrames": 30}
        second = {"assetId": video, "startFrame": 90, "durationFrames": 30}
        draft_url = root + "/direction/assembly-draft"
        sound_url = root + f"/direction/scene-cards/{card_id}/sound"

        def draft_for(current, clips):
            response = client.put(draft_url, headers=auth, json={
                "expectedRevision": current["revision"], "assembly": {"clips": clips},
            })
            assert response.status_code == 200, response.text
            return response.json()

        doc = draft_for(doc, [first, second])
        plan = {"intent": "Pontuar a confirmação", "layers": [{
            "assetId": audio, "role": "effects", "anchor": {"sourceFrame": 36, "cue": "Orçamento restaurado"},
        }]}
        response = client.put(sound_url, headers=auth, json={"expectedRevision": doc["revision"], "plan": plan})
        assert response.status_code == 200, response.text
        doc = response.json()
        assert client.get(sound_url, headers=auth).json()["events"] == [{"layerIndex": 0, "frame": 6, "issue": None}]
        doc = draft_for(doc, [second, first])
        assert client.get(sound_url, headers=auth).json()["events"][0]["frame"] == 36
        key = {**auth, "Idempotency-Key": "scene-sound-window"}
        payload = {"expectedRevision": doc["revision"], "window": {"startFrame": 30, "endFrame": 45}}
        response = client.post(sound_url + "/render", headers=key, json=payload)
        assert response.status_code == 202, response.text
        revision = response.json()["id"]
        assert client.post(sound_url + "/render", headers=key, json=payload).json()["id"] == revision
        history = client.get(root + "/direction", headers=auth).json()["items"]
        row = next(item for item in history if item["id"] == revision)
        assert row["status"] == "succeeded", row
        assert row["input"]["sceneSound"]["events"][0]["frame"] == 36
        asset = row["result"]["media"][0]["assetId"]
        preview = client.get(root + f"/direction/{revision}/{asset}/content", headers=auth)
        assert preview.status_code == 200
        pcm = subprocess.check_output([tool("ffmpeg"), "-v", "error", "-i", "-", "-ac", "1",
                                       "-f", "s16le", "-"], input=preview.content)
        frame_size = 2
        assert len(pcm) == 15 * 1600 * frame_size
        byte_offset = 6 * 1600 * frame_size
        assert not any(pcm[:byte_offset])
        assert any(pcm[byte_offset:byte_offset + 1600 * frame_size])
        change = client.put(sound_url, headers=auth, json={
            "expectedRevision": doc["revision"], "plan": {**plan, "intent": "Outra versão"},
        }).json()
        restored = client.put(sound_url + "/restore/" + revision, headers=auth,
                              json={"expectedRevision": change["revision"]})
        assert restored.status_code == 200, restored.text
        assert client.get(sound_url, headers=auth).json()["plan"]["intent"] == plan["intent"]
        doc = restored.json()
        full = client.post(sound_url + "/render", headers={**auth, "Idempotency-Key": "scene-sound-full"},
                           json={"expectedRevision": doc["revision"], "exportStems": True})
        assert full.status_code == 202, full.text
        renders = client.get(root + "/direction", headers=auth).json()["items"]
        full_row = next(item for item in renders if item["id"] == full.json()["id"])
        assert full_row["status"] == "succeeded" and full_row["result"]["durationSeconds"] == 2
        assert [item.get("role") for item in full_row["result"]["media"]] == [None, "effects"]
        doc = draft_for(doc, [first, second, first])
        assert client.get(sound_url, headers=auth).json()["events"][0]["issue"] == "anchor_ambiguous"
        doc = draft_for(doc, [second])
        assert client.get(sound_url, headers=auth).json()["events"][0]["issue"] == "anchor_trimmed"
        invalid = client.post(sound_url + "/render", headers={**auth, "Idempotency-Key": "scene-sound-trimmed"},
                              json={"expectedRevision": doc["revision"]})
        assert invalid.status_code == 409, invalid.text
        assert invalid.json()["detail"]["code"] == "direction_sound_events_unresolved"


def test_inspect_video_sound_and_reuse_trimmed_audio(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    source = tmp_path / "original.mp4"
    command(["-f", "lavfi", "-i", "color=black:s=160x160:r=30:d=2",
             "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100:duration=2",
             "-c:v", "libx264", "-threads", "2", "-c:a", "aac", str(source)])
    with TestClient(app) as client:
        doc, root = project(client, auth)
        video, doc = upload(client, auth, doc, root, source, "video/mp4")
        request = {"expectedRevision": doc["revision"], "operation": "extract_audio",
                   "audioExcerpt": {"assetId": video, "window": {"startFrame": 15, "endFrame": 45}}}
        denied = client.post(root + "/direction", headers={**auth, "Idempotency-Key": "sound-commercial"},
                             json={**request, "commercialAudio": True})
        assert denied.status_code == 422 and denied.json()["detail"]["code"] == "direction_audio_rights_unverified"
        revision = submit(client, auth, root, request, "sound-inspect-01")
        history = client.get(root + "/direction", headers=auth).json()["items"]
        item = next(item for item in history if item["id"] == revision)
        assert item["status"] == "succeeded", item
        metrics = item["result"]["audioInspection"]
        assert metrics["sourceStartMs"] == 500 and metrics["sourceEndMs"] == 1500
        assert metrics["sampleRate"] == 44_100 and metrics["previewSampleRate"] == 48_000
        assert metrics["integratedLufs"] < 0 and metrics["truePeakDbtp"] < 0
        excerpt = item["result"]["media"][0]["assetId"]
        store = client.get(root + "/direction/sound-materials", headers=auth, params={"min_duration_ms": 1000})
        assert {(item["assetId"], item["durationMs"]) for item in store.json()["items"]} == {(excerpt, 1000)}
        mixed = submit(client, auth, root, {
            "expectedRevision": doc["revision"], "operation": "mix",
            "assembly": {"clips": [{"assetId": video, "durationFrames": 60}]},
            "layers": [{"assetId": excerpt, "role": "ambience"}],
        }, "sound-extract-mix")
        items = client.get(root + "/direction", headers=auth).json()["items"]
        assert next(item for item in items if item["id"] == mixed)["status"] == "succeeded"


def test_scene_review_moments_are_ordered_and_bound_to_the_window():
    start = {"id": str(uuid4()), "atMs": 13000, "kind": "cue", "description": "Primeira pista"}
    end = {"id": str(uuid4()), "atMs": 23000, "kind": "return", "description": "Retorno"}
    base = {"id": str(uuid4()), "expectedRevision": 1, "evidence": {
        "assetId": "cut", "checksum": "1" * 64, "startMs": 13000, "endMs": 23000,
    }}
    saved = SaveSceneReview.model_validate({**base, "moments": [end, start]})
    assert saved.model_dump(mode="json", by_alias=True)["moments"] == [start, end]
    for invalid in ({**start, "atMs": 12999}, {**end, "atMs": 23001}):
        with pytest.raises(ValidationError, match="scene_review_moment_outside_window"):
            SaveSceneReview.model_validate({**base, "moments": [invalid]})
    with pytest.raises(ValidationError, match="scene_review_moment_duplicate_id"):
        SaveSceneReview.model_validate({**base, "moments": [start, start]})
    assert SaveSceneReview.model_validate({**base, "observation": "Parecer salvo"}).moments == []


def test_scene_comparison_requires_visible_video_and_unique_alternatives(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    with TestClient(app) as client:
        doc, root = project(client, auth)
        card = {"id": str(uuid4()), "title": "Comparação", "visualAnchor": "Mesma posição do campo"}
        candidate = {"id": str(uuid4()), "evidence": {
            "assetId": str(uuid4()), "checksum": "1" * 64, "startMs": 1000, "endMs": 2000,
        }}
        path = root + "/direction/scene-cards"
        for alternatives, status in [([candidate, candidate], 422), ([candidate], 404)]:
            response = client.put(path, headers=auth, json={
                "expectedRevision": doc["revision"], "card": {**card, "alternatives": alternatives},
            })
            assert response.status_code == status, response.text
        saved = client.put(path, headers=auth, json={"expectedRevision": doc["revision"], "card": card})
        assert saved.status_code == 200, saved.text
        assert saved.json()["composition"]["narrative"]["sceneCards"]["items"][0]["visualAnchor"] == card["visualAnchor"]
        assert saved.json()["assets"] == doc["assets"]


def test_labeled_scene_material_search_keeps_useful_timed_results(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    corpus = Path(__file__).resolve().parents[2] / "benchmarks/studios/editing/scene-material-search-pt-br.v1.json"
    samples = json.loads(corpus.read_text(encoding="utf-8"))
    with TestClient(app) as client:
        doc, root = project(client, auth)
        workspace = doc["workspaceId"]
        cuts = {}
        for index, cut in enumerate(dict.fromkeys(item["cut"] for item in samples["annotations"]), 1):
            identifier, checksum = str(uuid4()), f"{index:064x}"
            cuts[cut] = LibraryAsset(id=identifier, title=cut + ".mp4", workspace_id=workspace,
                asset_type="video", media_type="video/mp4", storage_key=f"{workspace}/raw/{identifier}.mp4", checksum_sha256=checksum)
        cards = []
        for entry in samples["annotations"]:
            asset = cuts[entry["cut"]]
            cards.append(SceneCard(id=uuid4(), title=entry["title"], visual_proof=entry["proof"], editorial_role=entry["role"],
                evidence_clock="cut", evidence=SceneEvidence(asset_id=asset.id, checksum=asset.checksum_sha256,
                    start_ms=entry["startMs"], end_ms=entry["endMs"])))
        with SessionLocal() as db:
            db.add_all(cuts.values())
            record = db.get(CreativeDocument, doc["documentId"])
            contract = record_to_contract(record)
            composition = contract.composition.model_copy(update={"narrative": {**contract.composition.narrative,
                "sceneCards": SceneCards(items=cards).model_dump(mode="json", by_alias=True)}})
            assets = [AssetReferenceV1(id=asset.id, media_type=asset.media_type, checksum=asset.checksum_sha256) for asset in cuts.values()]
            evidence_by_label = {entry["id"]: (cuts[entry["cut"]].id, entry["startMs"], entry["endMs"])
                                 for entry in samples["annotations"]}
            persist_contract(record, contract.model_copy(update={"composition": composition, "assets": assets}))
            db.commit()
        for case in samples["cases"]:
            response = client.get(root + "/direction/scene-materials", headers=auth, params={
                "q": case["query"], "role": case["role"], "scope": "project",
            })
            assert response.status_code == 200, response.text
            hits = response.json()["items"][:5]
            if case["useful"]:
                titled = {(item["assetId"], item["window"]["startMs"], item["window"]["endMs"])
                          for item in hits if item["window"] and item["access"] == "linked"}
                assert titled.intersection(evidence_by_label[label] for label in case["useful"]), case["id"]
            if case["id"] == "material-ausente":
                assert hits == []


def test_scene_action_search_uses_current_annotated_intervals(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    clip = tmp_path / "Café e filtro.mp4"
    command(["-f", "lavfi", "-i", "color=c=black:s=96x96:r=30:d=2", "-pix_fmt", "yuv420p", str(clip)])
    required = {"subject": "água clara", "action": "cai no filtro", "initialState": "pó seco", "result": "pó escurece"}
    with TestClient(app) as client:
        doc, root = project(client, auth)
        asset, doc = upload(client, auth, doc, root, clip, "video/mp4")
        path = root + "/direction/scene-cards"
        prefix = root + "/direction"

        def save(card, status=200):
            nonlocal doc
            response = client.put(path, headers=auth, json={"expectedRevision": doc["revision"], "card": card})
            assert response.status_code == status, response.text
            if status == 200:
                doc = response.json()
                return next(item for item in doc["composition"]["narrative"]["sceneCards"]["items"]
                            if item["id"] == card["id"])
            return response.json()

        request_id = str(uuid4())
        request = {"id": request_id, "title": "Provar o preparo", "editorialRole": "acao", "actionRequirement": required}
        assert save(request)["actionRequirement"] == required
        assert save({"id": request_id, "title": "Preparo"})["actionRequirement"] == required
        rejected = save({"id": str(uuid4()), "title": "Sem vínculo", "observedAction": required}, 422)
        assert rejected["detail"]["code"] == "scene_observed_action_requires_evidence"

        wrong = {"id": str(uuid4()), "title": "Café no filtro e na xícara", "editorialRole": "contexto",
                 "visualProof": "Água, filtro e xícara", "evidence": {"assetId": asset, "startMs": 1050, "endMs": 1900},
                 "observedAction": {"subject": "café extraído", "action": "cai na xícara", "initialState": "xícara vazia"}}
        save(wrong)

        def search():
            response = client.get(prefix + "/scene-materials", headers=auth, params={"card_id": request_id})
            assert response.status_code == 200, response.text
            return response.json()

        result = search()
        assert result["actionSearch"]["status"] == "missing_evidence"
        assert result["items"][0]["actionFit"]["status"] == "context_only"
        assert client.get(prefix + "/scene-materials", headers=auth, params={"card_id": str(uuid4())}).status_code == 404
        assert "actionSearch" not in client.get(prefix + "/scene-materials", headers=auth, params={"q": "café"}).json()

        right = {"id": str(uuid4()), "title": "Detalhe", "editorialRole": "acao",
                 "evidence": {"assetId": asset, "startMs": 100, "endMs": 1000}, "observedAction": required}
        save(right)
        unchanged = {key: value for key, value in right.items() if key != "observedAction"}
        assert save(unchanged)["observedAction"] == required
        result = search()
        assert result["actionSearch"]["status"] == "candidate_available"
        first = result["items"][0]
        assert first["actionFit"]["missingFields"] == [] and first["window"]["startMs"] == 100
        assert first["title"] == clip.name and first["access"] == "linked"

        update = {**unchanged, "evidence": {**right["evidence"], "startMs": 200}}
        assert "observedAction" not in save(update)
        assert search()["actionSearch"]["status"] == "missing_evidence"
        save(right)
        with SessionLocal() as db:
            db.get(LibraryAsset, asset).checksum_sha256 = "1" * 64
            db.commit()
        stale = search()
        assert stale["actionSearch"]["status"] == "missing_evidence"
        assert all(item["window"] is None for item in stale["items"])


def test_shot_reading_window_and_assembly_position():
    checksum = "1" * 64
    raw = {"id": str(uuid4()), "alternativeId": str(uuid4()), "role": "comparacao", "startMs": 2000, "endMs": 4000,
           "expectedEvidence": {"assetId": "source", "checksum": checksum, "startMs": 1000, "endMs": 5000},
           "expectedClock": "source", "readingWindow": {"startMs": 2500, "endMs": 3500}}
    shot = SaveSceneShot.model_validate(raw)
    with pytest.raises(ValidationError, match="scene_shot_invalid_reading_window"):
        SaveSceneShot.model_validate({**raw, "readingWindow": {"startMs": 1999, "endMs": 3500}})
    plan = AssemblyDraft.model_validate({"assembly": {"clips": [{"assetId": "lead", "durationFrames": 30},
                    {"assetId": "source", "startFrame": 60, "durationFrames": 60,
                     "transition": {"kind": "dissolve", "durationFrames": 6}}]}, "checksums": {"source": checksum, "lead": "2" * 64}})
    reading = SceneEvidence(asset_id="source", checksum=checksum, **shot.reading_window.model_dump())
    result = scene_positions.positions(reading, "source", plan, plan.checksums)
    assert result["status"] == "mapped"
    assert [(item["startFrame"], item["endFrame"]) for item in result["occurrences"]] == [(39, 69)]
    assert scene_positions.positions(reading, "cut", plan, plan.checksums) == {"status": "cut", "startMs": 2500, "endMs": 3500}
    assert scene_positions.positions(reading, "source", plan, {**plan.checksums, "source": "3" * 64}) == {"status": "stale_media"}


def test_scene_coverage_reports_gaps_and_tracks_selected_motion_clip(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    clip = tmp_path / "coverage.mp4"
    command(["-f", "lavfi", "-i", "color=c=black:s=96x96:r=30:d=2", "-pix_fmt", "yuv420p", str(clip)])
    with TestClient(app) as client:
        doc, root = project(client, auth, editing_mode="motion")
        asset, doc = upload(client, auth, doc, root, clip, "video/mp4")
        checksum = next(item["checksum"] for item in doc["assets"] if item["id"] == asset)
        evidence = {"assetId": asset, "checksum": checksum, "startMs": 0, "endMs": 1900}
        card, alternative = str(uuid4()), str(uuid4())
        url = root + "/direction/scene-cards"
        saved = client.put(url, headers=auth, json={"expectedRevision": doc["revision"], "card": {
            "id": card, "title": "Processo", "alternatives": [{"id": alternative, "evidence": evidence}],
        }})
        assert saved.status_code == 200, saved.text
        shots_url = f"{url}/{card}/shots"
        base = {"alternativeId": alternative, "expectedEvidence": evidence, "expectedClock": "source"}
        context = {**base, "id": str(uuid4()), "role": "contexto", "startMs": 0, "endMs": 500}
        action = {**base, "id": str(uuid4()), "role": "acao", "startMs": 500, "endMs": 1500,
                  "continuityNote": "Retoma o gesto", "timelineItemId": "second",
                  "readingWindow": {"startMs": 600, "endMs": 1200}}
        intent = {"mode": "process", "anchor": "Ordem do preparo", "requiredRoles": ["contexto", "acao"]}
        first_revision = saved.json()["revision"]
        saved = client.put(shots_url, headers=auth, json={"expectedRevision": first_revision,
                                                         "shots": [context], "intent": intent})
        assert saved.status_code == 200, saved.text
        report = client.get(shots_url, headers=auth).json()
        assert report["coverage"]["missingRoles"] == ["acao"]
        assert report["alternatives"][0]["access"] == "linked"
        assert report["positions"][context["id"]]["range"]["status"] == "no_match"
        shots = {"expectedRevision": report["revision"], "shots": [context, action]}
        assert client.put(shots_url, headers=auth, json={**shots, "expectedRevision": first_revision}).status_code == 409
        saved = client.put(shots_url, headers=auth, json=shots)
        assert saved.status_code == 200, saved.text
        timeline = {"schemaVersion": "studio.media-timeline.v1", "durationFrames": 100,
                    "frameRate": {"numerator": 30, "denominator": 1}, "tracks": [{
                        "id": "picture", "kind": "video", "clips": [
                            {"id": "first", "assetId": asset, "timeline": {"startFrame": 0, "durationFrames": 45}},
                            {"id": "second", "assetId": asset, "timeline": {"startFrame": 60, "durationFrames": 24},
                             "source": {"startMicroseconds": 500_000, "durationMicroseconds": 800_000}},
                        ],
                    }]}
        saved = client.put(root + "/timeline", headers={**auth, "Idempotency-Key": "scene-coverage-map"},
                           json={"expectedRevision": saved.json()["revision"], "timeline": timeline})
        assert saved.status_code == 200, saved.text
        report = client.get(shots_url, headers=auth).json()
        assert report["coverage"] == {"intent": intent, "missingRoles": [], "availableRoles": ["acao", "contexto"],
                                      "unannotatedJoins": [], "unavailableShotIds": []}
        positions = report["positions"][action["id"]]
        assert positions["sourceHandles"] == {"beforeMs": 500, "afterMs": 400}
        assert positions["range"]["occurrences"] == [{"itemId": "second", "startFrame": 60, "endFrame": 84}]
        assert positions["reading"]["occurrences"] == [{"itemId": "second", "startFrame": 63, "endFrame": 81}]

        with SessionLocal() as db:
            db.get(LibraryAsset, asset).checksum_sha256 = "2" * 64
            db.commit()
        report = client.get(shots_url, headers=auth).json()
        assert set(report["coverage"]["unavailableShotIds"]) == {context["id"], action["id"]}
        assert report["coverage"]["missingRoles"] == ["contexto", "acao"]
        assert report["alternatives"][0]["access"] == "changed"


def test_scene_reference_import_requires_exact_file_and_checked_usage(monkeypatch, tmp_path):
    reference = SceneExternalReference(id=uuid4(), title="History", url="https://commons.wikimedia.org/?curid=42",
        usage="permission_noted", usage_note="Uso do original com atribuição à autora.")
    path = tmp_path / "original"
    original = b"source file"
    queries = []

    def info(page_id, _deadline):
        queries.append(page_id)
        return {"mime": "video/webm", "size": len(original), "sha1": hashlib.sha1(original).hexdigest(),
            "url": "https://upload.wikimedia.org/wikipedia/commons/example.webm",
            "extmetadata": {"Artist": {"value": "Author"}, "LicenseShortName": {"value": "CC BY 4.0"}}}

    def download(url, target, hosts, *, max_bytes):
        assert hosts == ["upload.wikimedia.org"] and max_bytes == scene_reference_intake.MAX_BYTES
        target.write_bytes(original)
        return url

    monkeypatch.setattr(scene_reference_intake, "commons_file_info", info)
    monkeypatch.setattr(scene_reference_intake, "download_resource", download)
    with pytest.raises(ValueError, match="scene_reference_permission_required"):
        scene_reference_intake.prepare(reference.model_copy(update={"usage": "pending"}), path)
    assert queries == []
    metadata, source = scene_reference_intake.prepare(reference, path)
    assert metadata.kind == "video" and "Author" in metadata.usage_evidence
    assert source["pageUrl"] == str(reference.url) and source["sourceSha1"] == hashlib.sha1(original).hexdigest()
    monkeypatch.setattr(scene_reference_intake, "download_resource", lambda _url, target, *_args, **_kwargs: target.write_bytes(b"wrong byte"))
    with pytest.raises(ValueError, match="scene_reference_file_changed"):
        scene_reference_intake.prepare(reference, path)


def test_external_references_stay_on_the_scene_card(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    with TestClient(app) as client:
        doc, root = project(client, auth)
        path = root + "/direction/scene-cards"
        card = {"id": str(uuid4()), "title": "Comparar resultados", "materialGap": "Imagem com duas condições lado a lado"}
        reference = {"id": str(uuid4()), "title": "Exemplo de composição",
                     "url": "https://example.com/comparacao?versao=2#quadro", "usage": "reference_only"}
        for invalid in [
            [{**reference, "url": "javascript:alert(1)"}],
            [{**reference, "url": "https://usuario:senha@example.com/comparacao"}],
            [{**reference, "usage": "permission_noted", "usageNote": "  "}],
            [reference, reference],
        ]:
            response = client.put(path, headers=auth, json={"expectedRevision": doc["revision"],
                                  "card": {**card, "externalReferences": invalid}})
            assert response.status_code == 422, response.text

        response = client.put(path, headers=auth, json={"expectedRevision": doc["revision"],
                              "card": {**card, "externalReferences": [reference]}})
        assert response.status_code == 200, response.text
        saved = response.json()
        assert saved["assets"] == doc["assets"]
        document_path = "/api/v1/studios/v1/documents/" + doc["documentId"]
        reopened = client.get(document_path, headers=auth).json()
        row = reopened["composition"]["narrative"]["sceneCards"]["items"][0]
        assert row.get("evidence") is None and row["materialGap"] == card["materialGap"]
        assert row["externalReferences"] == [{**reference, "usageNote": ""}]
        import_path = f"{path}/{card['id']}/references/{reference['id']}/import"
        blocked = client.post(import_path, headers=auth, json={"expectedRevision": saved["revision"]})
        assert blocked.status_code == 409 and blocked.json()["detail"]["code"] == "scene_reference_permission_required"
        assert client.get(root + "/direction/scene-materials", headers=auth, params={"q": "composição"}).json()["items"] == []

        other = {"id": str(uuid4()), "title": "Outra cena"}
        response = client.put(path, headers=auth, json={"expectedRevision": saved["revision"], "card": other})
        assert response.status_code == 200, response.text
        saved = response.json()
        assert saved["composition"]["narrative"]["sceneCards"]["items"][1]["externalReferences"] == []
        renamed = {**card, "title": "Comparação entre versões"}
        response = client.put(path, headers=auth, json={"expectedRevision": saved["revision"], "card": renamed})
        assert response.status_code == 200, response.text
        saved = response.json()
        assert saved["composition"]["narrative"]["sceneCards"]["items"][0]["externalReferences"] == [{**reference, "usageNote": ""}]
        response = client.put(path, headers=auth, json={"expectedRevision": saved["revision"],
                              "card": {**renamed, "externalReferences": []}})
        assert response.status_code == 200, response.text
        assert response.json()["composition"]["narrative"]["sceneCards"]["items"][0]["externalReferences"] == []


def test_scene_reference_search_uses_editorial_role_and_declared_origin(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    queries = []

    def commons(query, deadline, *, reference_only):
        assert reference_only
        queries.append(query)
        return [
            {"pageid": 10, "title": "File:Outcome restoration.png", "imageinfo": [{"mime": "image/png"}]},
            {"pageid": 20, "title": "File:Outcome comparison chart.svg", "imageinfo": [{"mime": "image/svg+xml", "extmetadata": {
                "Artist": {"value": "<a>Author</a>"}, "LicenseShortName": {"value": "CC BY 4.0"},
                "LicenseUrl": {"value": "//creativecommons.org/licenses/by/4.0/"},
            }}]},
            {"pageid": 30, "title": "File:Outcome.ogg", "imageinfo": [{"mime": "audio/ogg"}]},
        ]

    monkeypatch.setattr(scene_reference_search, "commons_file_pages", commons)
    with TestClient(app) as client:
        doc, root = project(client, auth)
        path = root + "/direction/scene-reference-search"
        request = {"gap": "Outcome", "role": "comparacao"}
        denied = client.post(path, headers=headers(module="create-video", client="foreign"), json=request)
        assert denied.status_code == 404 and queries == []
        response = client.post(path, headers=auth, json=request)
        assert response.status_code == 200, response.text
        result = response.json()
        assert result["role"] == "comparacao" and result["terms"] == ["outcome"]
        first, second = result["items"]
        assert first["url"] == "https://commons.wikimedia.org/?curid=20"
        assert first["origin"] == {"provider": "wikimedia_commons", "author": "Author", "license": "CC BY 4.0",
                                   "licenseUrl": "https://creativecommons.org/licenses/by/4.0/"}
        assert first["usage"] == "pending" and second["usage"] == "reference_only"
        response = client.post(path, headers=auth, json={**request, "role": "consequencia", "terms": "outcome"})
        assert response.json()["items"][0]["url"] == "https://commons.wikimedia.org/?curid=10"
        assert queries == ["outcome", "outcome"]
        card = {"id": str(uuid4()), "title": "Resultado", "externalReferences": [{"id": str(uuid4()), **{
            key: first[key] for key in ("title", "url", "origin", "usage", "usageNote")
        }}]}
        response = client.put(root + "/direction/scene-cards", headers=auth,
                              json={"expectedRevision": doc["revision"], "card": card})
        assert response.status_code == 200, response.text
        assert response.json()["assets"] == doc["assets"]
        assert response.json()["composition"]["narrative"]["sceneCards"]["items"][0]["externalReferences"] == card["externalReferences"]

        def unavailable(*_args, **_kwargs):
            raise ValueError("craft_material_public_search_unavailable")

        monkeypatch.setattr(scene_reference_search, "commons_file_pages", unavailable)
        assert client.post(path, headers=auth, json=request).status_code == 503


def test_real_preview_mix_and_revision_history(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    cut = tmp_path / "source.mp4"
    voice = tmp_path / "voice.wav"
    command(["-f", "lavfi", "-i", "color=red:size=320x320:rate=30:duration=6",
             "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "2", str(cut)])
    command(["-f", "lavfi", "-i", "sine=frequency=880:sample_rate=48000:duration=2", str(voice)])
    with TestClient(app) as client:
        doc, root = project(client, auth)
        video_id, doc = upload(client, auth, doc, root, cut, "video/mp4")
        voice_id, doc = upload(client, auth, doc, root, voice, "audio/wav")
        review_path = root + "/direction/sequence-review"
        window = {"asset_id": video_id, "start_ms": 1234, "end_ms": 1345}
        overview = client.get(review_path, headers=auth, params=window)
        assert overview.status_code == 200
        assert overview.json()["startMs"] == 1234 and overview.json()["endMs"] == 1345
        assert overview.json()["hasAudio"] is False and overview.json()["levels"] == []
        assert client.get(review_path, headers=auth, params={**window, "end_ms": 6001}).status_code == 422
        assert client.get(review_path, headers=auth, params={**window, "asset_id": voice_id}).status_code == 404
        card = {"id": str(uuid4()), "title": "Demonstrar a mudança", "discovery": "A ação mudou", "editorialRole": "comparacao",
                "visualProof": "O mesmo objeto em outro estado",
                "evidence": {"assetId": video_id, "startMs": 1234, "endMs": 1345}}
        card_path = root + "/direction/scene-cards"
        payload = {"expectedRevision": doc["revision"], "card": card}
        invalid = {**card, "evidence": {**card["evidence"], "endMs": 6001}}
        assert client.put(card_path, headers=auth, json={**payload, "card": invalid}).status_code == 422
        saved = client.put(card_path, headers=auth, json=payload)
        assert saved.status_code == 200, saved.text
        reopened = client.get("/api/v1/studios/v1/documents/" + doc["documentId"], headers=auth).json()
        assert reopened["revision"] == doc["revision"] + 1
        evidence = reopened["composition"]["narrative"]["sceneCards"]["items"][0]["evidence"]
        assert evidence == {**card["evidence"], "checksum": overview.json()["checksum"]}
        materials = root + "/direction/scene-materials"
        found = client.get(materials, headers=auth, params={"q": "estado", "role": "comparacao"}).json()["items"]
        assert len(found) == 1
        assert found[0]["window"] == evidence and found[0]["matchedTerms"] == ["estado"]
        assert found[0]["access"] == "linked"
        assert client.get(materials, headers=auth, params={"q": "estado", "role": "retorno"}).json()["items"] == []
        assert client.get(materials, headers=auth, params={"q": "estado", "exclude_card": card["id"]}).json()["items"] == []
        assert client.get(materials, headers=headers(module="create-video", client="foreign")).status_code == 404
        assert client.put(card_path, headers=auth, json=payload).status_code == 409
        assert client.get(review_path, headers=auth, params={**window, "expected_checksum": "0" * 64}).status_code == 409
        doc = reopened
        script = {"id": str(uuid4()), "title": "Comparação", "text": "A hipótese encontra um resultado."}
        script_path = root + "/direction/scene-script"
        response = client.put(script_path, headers=auth, json={"expectedRevision": doc["revision"], "excerpt": script})
        assert response.status_code == 200, response.text
        doc = response.json()
        card["script"] = {"id": script["id"], "version": 1}
        response = client.put(card_path, headers=auth, json={"expectedRevision": doc["revision"], "card": card})
        assert response.status_code == 200, response.text
        doc = response.json()
        response = client.put(script_path, headers=auth, json={
            "expectedRevision": doc["revision"], "excerpt": {**script, "text": "O resultado mudou entre testes."},
        })
        assert response.status_code == 200, response.text
        doc = response.json()
        assert doc["composition"]["narrative"]["sceneCards"]["items"][0]["script"] == {**script, "version": 1}
        assert doc["composition"]["narrative"]["sceneScript"]["items"][0]["version"] == 2
        plan = {"clips": [{"assetId": video_id, "durationFrames": 45},
                          {"assetId": video_id, "startFrame": 35, "durationFrames": 25,
                           "transition": {"kind": "dissolve", "durationFrames": 5}}]}
        draft_path = root + "/direction/assembly-draft"
        response = client.put(draft_path, headers=auth, json={"expectedRevision": doc["revision"], "assembly": plan})
        assert response.status_code == 200, response.text
        doc = response.json()
        positions_path = root + "/direction/scene-positions"
        projected = client.get(positions_path, headers=auth).json()[card["id"]]
        assert projected["fps"] == 30
        assert [(item["startFrame"], item["endFrame"]) for item in projected["occurrences"]] == [(38, 41), (43, 46)]
        assert projected["occurrences"][0]["overlaps"] == [{
            "clipIndex": 1, "assetId": video_id, "startFrame": 40, "endFrame": 41,
            "sourceStartFrame": 35, "sourceEndFrame": 36,
        }]
        replacement = {"clips": [{"assetId": video_id, "startFrame": 70, "durationFrames": 15}]}
        response = client.put(draft_path, headers=auth, json={"expectedRevision": doc["revision"], "assembly": replacement})
        assert response.status_code == 200, response.text
        doc = response.json()
        assert client.get(positions_path, headers=auth).json()[card["id"]] == {
            "status": "no_match", "fps": 30, "occurrences": [],
        }
        response = client.put(card_path, headers=auth, json={
            "expectedRevision": doc["revision"], "card": {**card, "evidenceClock": "cut"},
        })
        assert response.status_code == 200, response.text
        doc = response.json()
        assert client.get(positions_path, headers=auth).json()[card["id"]] == {
            "status": "cut", "startMs": 1234, "endMs": 1345,
        }
        reviews_path = f"{root}/direction/scene-cards/{card['id']}/reviews"
        review = {"id": str(uuid4()), "expectedRevision": doc["revision"], "clock": "cut", "evidence": evidence,
                  "decision": "preserve", "observation": "A imagem sustenta a comparação.",
                  "screenText": [{"startMs": 1234, "endMs": 1300, "text": "Resultado"}]}
        assert client.post(reviews_path, headers=auth, json={
            **review, "screenText": [{"startMs": 1233, "endMs": 1300, "text": "Fora da janela"}],
        }).status_code == 422
        saved_review = client.post(reviews_path, headers=auth, json=review)
        assert saved_review.status_code == 200, saved_review.text
        assert client.post(reviews_path, headers=auth, json=review).json()["id"] == saved_review.json()["id"]
        assert client.post(reviews_path, headers=auth, json={**review, "observation": "Outra"}).status_code == 409
        current_notes = client.get(reviews_path, headers=auth, params={"current_only": True}).json()["items"]
        assert current_notes == [saved_review.json()]
        assert current_notes[0]["status"] == "current" and current_notes[0]["evidence"] == evidence
        assert client.get(reviews_path, headers=headers(module="create-video", client="foreign")).status_code == 404
        with SessionLocal() as db:
            asset = db.get(LibraryAsset, video_id)
            asset.checksum_sha256 = "0" * 64
            db.commit()
        assert client.get(positions_path, headers=auth).json()[card["id"]]["reviewStatus"] == "material_changed"
        assert client.post(reviews_path, headers=auth, json=review).status_code == 409
        with SessionLocal() as db:
            asset = db.get(LibraryAsset, video_id)
            asset.checksum_sha256 = evidence["checksum"]
            before_metadata = asset.object_metadata
            asset.object_metadata = {**before_metadata, "usageRole": "reference_only"}
            db.commit()
        unavailable = client.get(reviews_path, headers=auth).json()["items"]
        assert unavailable[0]["status"] == "unavailable" and unavailable[0]["screenText"] == review["screenText"]
        with SessionLocal() as db:
            asset = db.get(LibraryAsset, video_id)
            asset.object_metadata = before_metadata
            db.commit()
        response = client.put(card_path, headers=auth, json={
            "expectedRevision": doc["revision"], "card": {**card, "evidenceClock": "cut",
                                                           "evidence": {**card["evidence"], "endMs": 1360}},
        })
        assert response.status_code == 200, response.text
        doc = response.json()
        assert client.get(positions_path, headers=auth).json()[card["id"]]["reviewStatus"] == "window_changed"
        assert client.get(reviews_path, headers=auth, params={"current_only": True}).json()["items"] == []
        original = client.get(reviews_path, headers=auth).json()["items"][0]
        assert original["id"] == saved_review.json()["id"] and original["evidence"]["endMs"] == 1345
        card.pop("script")
        assembly = {"aspect": "1:1", "clips": [
            {"assetId": video_id, "startFrame": 0, "durationFrames": 150},
            {"assetId": video_id, "startFrame": 2, "durationFrames": 30},
        ]}
        base = {"expectedRevision": doc["revision"], "assembly": assembly}
        timing = {**base, "operation": "timing", "cues": [
            {"clipIndex": 0, "kind": "voice", "label": "Cinema", "startFrame": 0, "endFrame": 155,
             "startMs": 0, "endMs": 5150},
        ]}
        time_id = submit(client, auth, root, timing, "timing-cinema")
        assert submit(client, auth, root, timing, "timing-cinema") == time_id
        mix_id = submit(client, auth, root, {**base, "operation": "mix", "layers": [
            {"assetId": voice_id, "role": "voice", "offsetFrames": 124},
        ]}, "mix-cinema")
        history = client.get(root + "/direction", headers=auth).json()["items"]
        items = {row["id"]: row for row in history}
        assert items[time_id]["result"]["scenes"][0]["cues"][0]["afterFrames"] == 5
        assert items[time_id]["result"]["scenes"][0]["cues"][0]["afterMs"] == 150
        assert items[mix_id]["status"] == "succeeded", items[mix_id]
        mix = items[mix_id]["result"]["media"][0]["assetId"]
        selected = {**assembly, "audioAssetId": mix}
        selection = {**base, "operation": "decision", "direction": "A voz entra no ponto da virada.",
                     "selectedAssetId": mix, "priorRevisionId": mix_id, "assembly": selected}
        decision = submit(client, auth, root, selection, "mix-choice-cinema")
        assert submit(client, auth, root, selection, "mix-choice-cinema") == decision
        preview = submit(client, auth, root, {**base, "operation": "preview", "cutIndex": 1,
                                             "beforeFrames": 20, "afterFrames": 15, "assembly": selected}, "cut-cinema")
        row = next(item for item in client.get(root + "/direction", headers=auth).json()["items"] if item["id"] == preview)
        assert row["status"] == "succeeded", row
        assert (row["result"]["startFrame"], row["result"]["cutFrame"], row["result"]["endFrame"]) == (130, 150, 165)
        media_id = row["result"]["media"][0]["assetId"]
        response = client.get(f"{root}/direction/{preview}/{media_id}/content", headers=auth)
        assert response.status_code == 200, response.text[:200] if response.status_code != 200 else ""
        path = tmp_path / "preview.mp4"
        path.write_bytes(response.content)
        assert any(s["codec_type"] == "audio" for s in probe(path)["streams"])
        assembly_ffmpeg.verify_video(path, 35)
        foreign = headers(module="create-video", client="foreign")
        assert client.get(root + "/direction", headers=foreign).status_code == 404
        updated = client.put("/api/v1/studios/v1/documents/" + doc["documentId"], headers=auth,
                             json={"expectedRevision": doc["revision"], "document": {**doc, "title": "Cinema revisto"}})
        assert updated.status_code == 200
        revisions = client.get(root + "/direction", headers=auth).json()["items"]
        assert all(row["stale"] for row in revisions)
        choice = next(row["result"] for row in revisions if row["id"] == decision)
        assert choice == {"selectedAssetId": mix, "mixRevisionId": mix_id, "reason": selection["direction"]}
        shortened = {**timing, "expectedRevision": updated.json()["revision"], "priorRevisionId": time_id,
                     "cues": [{**timing["cues"][0], "endFrame": 144, "endMs": 4800}]}
        revised_time = submit(client, auth, root, shortened, "cinema-timing-second")
        comparison = client.get(root + "/direction", headers=auth).json()
        timings = {row["id"]: row for row in comparison["items"] if row["operation"] == "timing"}
        assert timings[time_id]["stale"] and not timings[revised_time]["stale"]
        assert timings[revised_time]["result"]["scenes"][0]["cues"][0]["holdMs"] == 200
        assert comparison["projectCost"] == {"costUsd": 0, "reservedUsd": 0}

        other = {**draft(doc["workspaceId"]), "title": "Outro projeto", "correlationId": "separate-direction-project"}
        other["composition"]["narrative"] = {"assemblyEngine": "moneyprinterturbo"}
        created = client.post("/api/v1/studios/v1/documents", headers=auth, json=other)
        assert created.status_code == 201, created.text
        other_root = f"/api/v1/studios/v1/video/documents/{created.json()['documentId']}/direction"
        assert client.get(other_root, headers=auth).json()["items"] == []
        assert client.get(other_root + "/sequence-review", headers=auth, params=window).status_code == 404
        foreign_card = client.put(other_root + "/scene-cards", headers=auth, json={
            "expectedRevision": created.json()["revision"], "card": card,
        })
        assert foreign_card.status_code == 404
        library = other_root + "/scene-materials"
        assert client.get(library, headers=auth, params={"q": "estado", "scope": "project"}).json()["items"] == []
        assert client.get(library, headers=auth, params={"q": "estado"}).json()["items"][0]["access"] == "usage_required"
        request = {"expectedRevision": created.json()["revision"], "card": card, "attachFromLibrary": True}
        assert client.put(other_root + "/scene-cards", headers=auth, json=request).status_code == 422
        with SessionLocal() as db:
            asset = db.get(LibraryAsset, video_id)
            asset.object_metadata = {**asset.object_metadata, "editingResource": {"usageEvidence": "Acervo do projeto"},
                                     "usageRole": "reference_only"}
            db.commit()
        assert client.get(library, headers=auth, params={"q": "estado"}).json()["items"][0]["access"] == "reference"
        assert client.put(other_root + "/scene-cards", headers=auth, json=request).status_code == 422
        with SessionLocal() as db:
            asset = db.get(LibraryAsset, video_id)
            asset.object_metadata = {k: v for k, v in asset.object_metadata.items() if k != "usageRole"}
            db.commit()
        chosen = client.put(other_root + "/scene-cards", headers=auth, json=request)
        assert chosen.status_code == 200, chosen.text
        assert chosen.json()["assets"][0]["id"] == video_id
        assert client.get(other_root + "/sequence-review", headers=auth, params=window).status_code == 200
        assert client.get(f"{other_root}/{preview}/{media_id}/content", headers=auth).status_code == 404


def test_claude_catalog_receipt_and_budget(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    monkeypatch.setenv("CLICKO_DIRECTION_SKILLS_DIR", str(tmp_path / "empty-catalog"))
    monkeypatch.setattr(video_direction, "credential", lambda *_: "simulated")
    calls = []

    def upstream(request):
        call = json.loads(request.content)
        assert call["service_tier"] == "standard_only"
        calls.append(call)
        if len(calls) == 1:
            index = {entry["id"]: entry for entry in json.loads(call["messages"][0]["content"])["catalog"]}
            assert index["repertorio/anything2explainer"]["availability"] == "restricted"
            assert "revelação" in index["sol/pausa-e-revelacao"]["purpose"]
            assert "Ambiência" in index["som/zone-ambiente-fora-de-quadro"]["purpose"]
            assert not any(key.startswith("motion/") for key in index)
            content = [
                {"type": "tool_use", "name": "ler_guia", "id": "toolu_absent", "input": {"id": "motion/ausente"}},
                {"type": "tool_use", "name": "ler_guia", "id": "toolu_test", "input": {"id": "voice"}},
                {"type": "tool_use", "name": "ler_guia", "id": "toolu_sol", "input": {"id": "sol/pausa-e-revelacao"}},
                {"type": "tool_use", "name": "ler_guia", "id": "toolu_sound", "input": {"id": "som/zone-ambiente-fora-de-quadro"}},
            ]
        else:
            replies = call["messages"][-1]["content"]
            assert json.loads(replies[0]["content"]) == {"status": "missing"}
            assert "tempo" in replies[1]["content"].lower()
            card = json.loads(replies[2]["content"])
            assert "59,5" in card["text"]
            assert card["nextOffset"] is None
            sound_card = json.loads(replies[3]["content"])
            assert "Como revisar" in sound_card["text"]
            assert sound_card["availability"] == "guide"
            content = [{"type": "text", "text": "A pausa deixa o nome mais claro."}]
        return httpx.Response(200, json={"content": content, "stop_reason": "tool_use" if len(calls) == 1 else "end_turn",
                                         "usage": {"input_tokens": 100, "output_tokens": 10}})

    original = httpx.Client
    with TestClient(app) as client:
        doc, root = project(client, auth)
        monkeypatch.setattr(video_direction.httpx, "Client", lambda **_: original(transport=httpx.MockTransport(upstream)))
        data = {"expectedRevision": doc["revision"], "operation": "claude", "direction": "Revise a voz."}
        key = submit(client, auth, root, data, "claude-voice-001")
        assert submit(client, auth, root, data, "claude-voice-001") == key
        history = client.get(root + "/direction", headers=auth).json()
        receipt = history["items"][0]
        assert receipt["status"] == "succeeded", receipt
        assert receipt["costUsd"] == 0.0003 and receipt["reservedUsd"] == 0
        assert receipt["result"]["consulted"][0]["id"] == "voice"
        card = read_card(lookup_catalog(), "sol/pausa-e-revelacao", 0)
        assert receipt["result"]["consulted"][1] == {key: card[key] for key in ("id", "sha256", "source")}
        sound_card = read_card(lookup_catalog(), "som/zone-ambiente-fora-de-quadro", 0)
        assert receipt["result"]["consulted"][2] == {key: sound_card[key] for key in ("id", "sha256", "source")}
        assert history["projectCost"] == {"costUsd": 0.0003, "reservedUsd": 0}
        assert len(calls) == 2
        out = client.post(root + "/direction", json={**data, "phase": "motion"},
                          headers={**auth, "Idempotency-Key": "claude-motion-001"})
        assert out.status_code == 422
        assert len(calls) == 2
        monkeypatch.setenv("CLICKO_DIRECTION_PHASE_CAPS", '{"voice":1000,"cuts":0,"sound":0,"motion":0}')
        denied = client.post(root + "/direction", json=data, headers={**auth, "Idempotency-Key": "claude-voice-002"})
        assert denied.status_code == 422
        assert denied.json()["detail"]["code"] == "direction_budget_exhausted"
        assert len(calls) == 2


def test_repertoire_exposes_unavailable_tools_without_loading_their_scripts(monkeypatch, tmp_path):
    monkeypatch.setenv("CLICKO_DIRECTION_SKILLS_DIR", str(tmp_path))
    for name, source in [
        ("bang-motion", "bangtutorial/bang-motion/tree/c1aa65e921c970d858705fcb4a53a8294d1a4131"),
        ("anything2explainer", "Vincentwei1021/anything2explainer/tree/8a2bf43cf656ee26b6b5801325f568031524896c"),
    ]:
        folder = tmp_path / name
        folder.mkdir()
        (folder / "SKILL.md").write_text("Guia de teste.", encoding="utf-8")
        (folder / "CLICKO-SOURCE.txt").write_text("https://github.com/" + source, encoding="utf-8")
    cards = lookup_catalog()
    assert read_card(cards, "motion/bang-motion", 0)["availability"] == "guide"
    assert read_card(cards, "motion/anything2explainer", 0) == {"status": "missing"}
    assert read_card(cards, "repertorio/anything2explainer", 0)["availability"] == "restricted"


def test_approved_evaluation_cap_allows_motion_without_increasing_the_default(monkeypatch):
    monkeypatch.delenv("CLICKO_DIRECTION_BUDGET_MICROUSD", raising=False)
    phases = '{"voice":500000,"cuts":750000,"sound":750000,"motion":1000000}'
    monkeypatch.setenv("CLICKO_DIRECTION_PHASE_CAPS", phases)
    assert video_direction.evaluation_cap() == 2_000_000
    assert sum(video_direction.phase_caps().values()) == 0
    monkeypatch.setenv("CLICKO_DIRECTION_BUDGET_MICROUSD", "3000000")
    assert sum(video_direction.phase_caps().values()) == 3_000_000
    assert video_direction.phase_caps()["motion"] == 1_000_000
    monkeypatch.setenv("CLICKO_DIRECTION_BUDGET_MICROUSD", "3000001")
    assert video_direction.evaluation_cap() == 0
    assert sum(video_direction.phase_caps().values()) == 0


def test_unknown_provider_outcome_holds_reserve_and_requires_new_revision(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    monkeypatch.setattr(video_direction, "credential", lambda *_: "simulated")
    calls = []

    def upstream(request):
        calls.append(request)
        if len(calls) == 1:
            raise httpx.ReadTimeout("Simulated missing response", request=request)
        return httpx.Response(200, json={"content": [{"type": "text", "text": "Manter uma pausa."}],
                                         "stop_reason": "end_turn", "usage": {"input_tokens": 100, "output_tokens": 10}})

    original = httpx.Client
    with TestClient(app) as client:
        doc, root = project(client, auth)
        monkeypatch.setattr(video_direction.httpx, "Client", lambda **_: original(transport=httpx.MockTransport(upstream)))
        review = {"expectedRevision": doc["revision"], "operation": "claude", "direction": "Revise a pausa."}
        failed = submit(client, auth, root, review, "uncertain-provider")
        assert submit(client, auth, root, review, "uncertain-provider") == failed
        stopped = client.get(root + "/direction", headers=auth).json()
        assert stopped["items"][0]["result"]["error"] == "direction_provider_outcome_unconfirmed"
        assert stopped["projectCost"]["reservedUsd"] == video_direction.RESERVE / 1_000_000
        assert len(calls) == 1
        again = submit(client, auth, root, {**review, "priorRevisionId": failed}, "explicit-new-review")
        status = client.get(root + "/direction", headers=auth).json()
        assert status["items"][0]["id"] == again and status["items"][0]["status"] == "succeeded"
        assert status["projectCost"]["costUsd"] == 0.00015
        assert status["projectCost"]["reservedUsd"] == stopped["projectCost"]["reservedUsd"]


def test_explicit_anthropic_authentication_failure_releases_reservation(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    monkeypatch.setattr(video_direction, "credential", lambda *_: "simulated")
    original = httpx.Client
    rejected = httpx.MockTransport(lambda _: httpx.Response(401, json={"error": {"type": "authentication_error"}}))
    with TestClient(app) as client:
        doc, root = project(client, auth)
        monkeypatch.setattr(video_direction.httpx, "Client", lambda **_: original(transport=rejected))
        request = {"expectedRevision": doc["revision"], "operation": "claude", "direction": "Compare os planos."}
        submit(client, auth, root, request, "auth-rejected")
        history = client.get(root + "/direction", headers=auth).json()
        assert history["items"][0]["result"]["error"] == "direction_provider_authentication_failed"
        assert history["projectCost"] == {"costUsd": 0, "reservedUsd": 0}


def test_scene_program_requires_manager_and_respects_hourly_limit(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    monkeypatch.setenv("CLICKO_DIRECTION_RENDER_IMAGE", "sha256:" + "a" * 64)
    monkeypatch.setenv("CLICKO_DIRECTION_SCENE_HOURLY_LIMIT", "0")
    request = {"expectedRevision": 1, "operation": "scene",
               "program": {"runtime": "node", "code": "console.log(1)", "width": 480, "height": 480, "frames": 1}}
    with TestClient(app) as client:
        doc, root = project(client, auth)
        request["expectedRevision"] = doc["revision"]
        member = headers(module="create-video", client="timeline-real", role="Member")
        denied = client.post(root + "/direction", json=request, headers={**member, "Idempotency-Key": "scene-member-1"})
        assert denied.status_code == 403, denied.text
        assert denied.json()["detail"]["code"] == "direction_scene_requires_manager"
        limited = client.post(root + "/direction", json=request, headers={**auth, "Idempotency-Key": "scene-owner-1"})
        assert limited.status_code == 429, limited.text
        assert limited.json()["detail"]["code"] == "direction_scene_rate_limited"


def test_scene_container_runtime_is_optional_and_validated(monkeypatch):
    from app.providers.studios import direction_scene

    monkeypatch.delenv("CLICKO_DIRECTION_CONTAINER_RUNTIME", raising=False)
    assert direction_scene.container_runtime() is None
    monkeypatch.setenv("CLICKO_DIRECTION_CONTAINER_RUNTIME", "runsc")
    assert direction_scene.container_runtime() == "runsc"
    monkeypatch.setenv("CLICKO_DIRECTION_CONTAINER_RUNTIME", "runsc --privileged")
    assert direction_scene.container_runtime() is None
