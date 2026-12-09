from array import array
from uuid import uuid4
from wave import open as wave_open

from fastapi.testclient import TestClient

from app.studio_app import app
from test_mcp_motion_timeline import keyed, new_document
from test_video_timeline_real import setup


def test_art_study_boundaries_and_catalog(monkeypatch, tmp_path):
    from app.services.studios import sol_art, video_repertoire

    auth = setup(monkeypatch, tmp_path)
    url = "/api/v1/studios/v1/video/art-studies/"
    with TestClient(app) as client:
        index = client.get(url + "sol", headers=auth).json()
        assert "moments" not in index
        cards = video_repertoire.lookup_catalog()
        moments = []
        for section in index["decisions"]:
            entry = client.get(url + "sol", headers=auth, params={"decision": section["id"]}).json()
            assert entry["sha256"] == index["sha256"]
            assert video_repertoire.read_card(cards, "arte-sol/" + section["id"], 0)["text"]
            moments.extend(entry["moments"])
        assert [m["startMs"] for m in moments] == list(range(0, 105000, 1000))
        assert [m["endMs"] for m in moments[:-1]] == [m["startMs"] for m in moments[1:]]
        assert moments[-1]["endMs"] == 104255
        assert client.get(url + "sol", headers=auth, params={"at_ms": 104254}).json()["moments"] == moments[-1:]
        assert client.get(url + "sol", headers=auth, params={"at_ms": 104255}).json()["status"] == "missing"
        assert client.get(url + "outra", headers=auth).json()["status"] == "missing"
        assert sol_art.consult("sol", "retorno", 1000)["status"] == "missing"


def test_motion_guides_are_shared_by_api_and_claude_catalog(monkeypatch, tmp_path):
    from app.services.studios import video_repertoire

    auth = setup(monkeypatch, tmp_path)
    url = "/api/v1/studios/v1/video/motion-guides"
    with TestClient(app) as client:
        guides = client.get(url, headers=auth).json()["guides"]
        assert len(guides) == 19
        assert client.get(url, headers=auth, params={"query": "oclusão"}).json()["guides"][0]["id"] == (
            "direcao-motion/revelacao-por-oclusao"
        )
        catalog = video_repertoire.lookup_catalog()
        for guide in guides:
            value = client.get(url, headers=auth, params={"guide_id": guide["id"]}).json()
            assert value["status"] == "available"
            assert value.get("how") or value["license"] == "MIT"
            assert guide["id"] in catalog
        assert client.get(url, headers=auth, params={"guide_id": "missing"}).json()["status"] == "missing"


def test_art_selection_reopens_the_pinned_composition_revision(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    with TestClient(app) as client:
        doc = new_document(client, auth)
        root = f"/api/v1/studios/v1/video/documents/{doc['documentId']}/direction"
        scene = f"{root}/compositions/heat"
        head = client.put(scene, headers=keyed(auth, "art-first-revision"), json={
            "expectedRevision": doc["revision"], "composition": {"durationFrames": 30, "layers": [
                {"id": "ponto", "label": "Ponto", "kind": "ellipse", "width": 20, "height": 20},
            ]},
        })
        assert head.status_code == 200, head.text
        composition = head.json()["compositionRevisionId"]
        option = {"id": str(uuid4()), "title": "Ponto cresce", "approach": "2d", "action": "O ponto se expande",
                  "reaction": "A forma preenche o quadro", "pointOfView": "Macro do ponto", "brandRole": "Motivo",
                  "styleFrames": [{"phase": "setup", "description": "Ponto pequeno"},
                                  {"phase": "payoff", "description": "Ponto em outra escala"}],
                  "compositionSource": {"kind": "layers", "revisionId": composition}}
        alternative = {**option, "id": str(uuid4()), "title": "Abrir pelo entorno", "approach": "capture",
                       "compositionSource": None}
        card = str(uuid4())
        body = {"id": card, "title": "Escala", "artDirection": {"options": [option, alternative],
                "selectedOptionId": option["id"], "choiceReason": "O objeto vem antes da transformação"}}
        invalid = {**option, "compositionSource": {"kind": "layers", "revisionId": str(uuid4())}}
        refused = client.put(f"{root}/scene-cards", headers=auth, json={"expectedRevision": doc["revision"],
            "card": {**body, "artDirection": {**body["artDirection"], "options": [invalid, alternative]}}})
        assert refused.status_code == 422
        assert refused.json()["detail"]["code"] == "scene_art_composition_unavailable"
        saved = client.put(f"{root}/scene-cards", headers=auth, json={"expectedRevision": doc["revision"], "card": body})
        assert saved.status_code == 200, saved.text
        next_head = client.put(scene, headers=keyed(auth, "art-update-revision"), json={
            "expectedRevision": saved.json()["revision"], "baseCompositionRevisionId": composition,
            "changes": [{"target": "ponto", "values": {"width": 24}}],
        })
        assert next_head.status_code == 200, next_head.text
        view = client.get(f"{root}/scene-cards/{card}/production", headers=auth)
        assert view.status_code == 200, view.text
        value = view.json()
        assert value["stages"]["composition"] == "recorded"
        assert value["stages"]["art"] == "review"
        assert "art_visual_evidence_insufficient" in value["artDirection"]["issues"]
        timeline = client.get(root.removesuffix("/direction") + "/timeline", headers=auth).json()
        assert timeline["artReview"]["scenes"][0]["issues"] == value["artDirection"]["issues"]
        assert timeline["capabilities"]["visualDirection"]["edit"]["reference"] == "sol/pausa-e-revelacao"
        assert value["stages"]["firstViewing"] == "pending"
        assert value["projectMetrics"]["programWindowsRendered"] == 0
        assert value["artDirection"]["options"][0]["compositionSource"] == {
            "kind": "layers", "revisionId": composition, "sceneId": "heat", "layerIds": ["ponto"],
            "sourceAssets": [], "status": "available",
        }


def test_pause_audio_persists_exact_revision_and_reuses_repeat(monkeypatch, tmp_path):
    auth = setup(monkeypatch, tmp_path)
    rate = 16000
    file = tmp_path / "pausa.wav"
    with wave_open(str(file), "wb") as out:
        out.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        tone = array("h", [8000, -8000] * (rate // 2))
        out.writeframes((tone + array("h", [0]) * rate + tone).tobytes())
    with TestClient(app) as client:
        doc = new_document(client, auth)
        root = f"/api/v1/studios/v1/video/documents/{doc['documentId']}"
        upload = client.post(f"{root}/assembly-materials/attach", headers=keyed(auth, "paused-audio-attach"),
                             data={"title": "Pausa"}, files={"file": (file.name, file.read_bytes(), "audio/wav")})
        assert upload.status_code == 201, upload.text
        asset, doc = upload.json()["asset"], upload.json()["document"]
        timeline = {"durationFrames": 90, "frameRate": {"numerator": 30, "denominator": 1}, "tracks": [
            {"id": "markers", "kind": "marker", "markers": [
                {"id": "question", "frame": 30, "label": "Pergunta"},
                {"id": "resume", "frame": 60, "label": "Retoma"},
            ]},
        ]}
        edit = client.put(f"{root}/timeline", headers=keyed(auth, "pause-audio-timeline"),
                          json={"expectedRevision": doc["revision"], "timeline": timeline})
        assert edit.status_code == 200, edit.text
        card = {"id": str(uuid4()), "title": "Pausa", "editorialDecision": {"familiarState": "A causa está em aberto",
            "openQuestion": "O que mudou?", "pause": {"mode": "anticipation", "questionMarkerId": "question",
                                                       "resumeMarkerId": "resume"}}}
        cards_url = f"{root}/direction/scene-cards"
        saved = client.put(cards_url, headers=auth, json={"expectedRevision": edit.json()["revision"], "card": card})
        assert saved.status_code == 200, saved.text
        path = f"{cards_url}/{card['id']}"
        body = {"expectedRevision": saved.json()["revision"], "assetId": asset["id"], "checksum": asset["checksumSha256"],
                "sourcePauseStartMs": 1000, "beforeMs": 900, "afterMs": 900, "minimumDropDb": 12}
        result = client.post(f"{path}/sound/inspect-pause", headers=auth, json=body)
        assert result.status_code == 200, result.text
        value = result.json()
        assert value["assessment"] == "target_met" and value["dropBeforeDb"] > 12
        assert value["levels"]["pause"]["endMs"] == 2000 and value["current"]
        assert client.post(f"{path}/sound/inspect-pause", headers=auth, json=body).json()["id"] == value["id"]
        report = client.get(f"{path}/production", headers=auth).json()
        assert report["soundReviews"][0]["id"] == value["id"] and report["stages"]["sound"] == "recorded"
        updated = client.put(cards_url, headers=auth, json={"expectedRevision": saved.json()["revision"],
                                                          "card": {**card, "title": "Pausa revista"}})
        assert updated.status_code == 200, updated.text
        assert client.post(f"{path}/sound/inspect-pause", headers=auth, json=body).status_code == 409
        stale = client.get(f"{path}/production", headers=auth).json()
        assert stale["soundReviews"][0]["current"] is False
        assert stale["stages"]["sound"] == "review"
