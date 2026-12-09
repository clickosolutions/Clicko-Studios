"""Check editorial direction against versioned timeline and archived cuts."""

import os
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.domain.studios.scene_cards import SceneDirectionIntent, SceneEditorialPause
from app.domain.studios.timeline_editor import TimelineSoundChoice
from app.domain.studios.video_direction import AudioLayer
from app.services.studios import preview_sound, scene_sound, timeline_direction, timeline_editorial
from app.studio_app import app
from test_clicko_studio_bridge import headers
from test_mcp_motion_timeline import keyed, new_document
from test_video_timeline_real import setup


def test_voice_audition_keeps_anchor_and_controls_the_sound_bed(monkeypatch):
    monkeypatch.setattr(scene_sound, "voice_takes", lambda *_: [{
        "lineIndex": 0, "takes": [{"assetId": "first", "playbackGainDb": 2},
                                 {"assetId": "second", "playbackGainDb": -3}],
    }])
    layers = [
        AudioLayer(asset_id="first", role="voice", offset_frames=15),
        AudioLayer(asset_id="bed", role="ambience", offset_frames=40),
    ]
    events = [{"frame": 15, "layerIndex": 0}, {"frame": 40, "layerIndex": 1}]
    choice = TimelineSoundChoice.model_validate({
        "roles": ["voice"], "voiceTake": {"lineIndex": 0, "layerIndex": 0, "assetId": "second"},
    })
    card = SimpleNamespace(sound=SimpleNamespace(layers=layers))
    chosen, timing = preview_sound.choose_layers(choice, layers, events, card, None, {})
    assert [(layer.asset_id, layer.offset_frames, layer.gain_db) for layer in chosen] == [("second", 15, -3)]
    assert timing == events[:1]
    assert layers[0].asset_id == "first"
    invalid = choice.model_copy(update={"voice_take": choice.voice_take.model_copy(update={"asset_id": "unrelated"})})
    with pytest.raises(ValueError, match="timeline_preview_voice_take_not_linked"):
        preview_sound.choose_layers(invalid, layers, events, card, None, {})


def test_continuity_checks_order_and_changed_meaning():
    opening = {"cardId": "first", "proofFrame": 30, "decision": {
        "motif": {"key": "same-field", "phase": "setup", "meaning": "Orçamento ausente"},
    }}
    ending = {"cardId": "last", "proofFrame": 90, "decision": {
        "motif": {"key": "same-field", "phase": "return", "meaning": "Orçamento recuperado"},
    }}
    assert timeline_editorial.motif_view([opening, ending])[0]["issues"] == []
    assert timeline_editorial.motif_view([ending])[0]["issues"] == ["motif_pair_missing"]
    assert timeline_editorial.motif_view([opening, {**ending, "proofFrame": 20}])[0]["issues"] == [
        "motif_order_unproven",
    ]


def test_continuity_uses_real_joins_and_keeps_missing_scene_visible():
    def clip(identifier, start, duration):
        return SimpleNamespace(id=identifier, timeline=SimpleNamespace(start_frame=start, duration_frames=duration))

    left, right, distant = clip("left", 0, 15), clip("right", 15, 10), clip("distant", 30, 10)
    track = SimpleNamespace(id="picture", kind="video", clips=[right, distant, left])
    timeline = SimpleNamespace(tracks=[track], transitions=[
        SimpleNamespace(track_id="picture", left_item_id="left", right_item_id="right", kind="reveal"),
    ])
    card = SimpleNamespace(timeline_item_ids=["left"])
    scene = {"cardId": "opening", "title": "Papel", "script": {"id": "opening"}, "discovery": "Mudança",
             "visualProof": "A mão move o papel", "visualAnchor": "Borda", "proofFrame": 12,
             "sound": {"continuity": "Cauda do papel"}, "issues": ["script_excerpt_changed"]}
    items = {item.id: (track, item) for item in track.clips}
    joins = timeline_editorial.continuity_view(timeline, items, [card], [scene])["joins"]
    assert len(joins) == 1
    assert joins[0]["frame"] == 15 and joins[0]["transition"] == "reveal"
    assert joins[0]["outgoingScenes"][0]["scriptChanged"] is True
    assert joins[0]["incomingScenes"] == []
    assert joins[0]["issues"] == ["join_scene_context_missing"]

    progression = {"inheritedState": "O papel espera", "visibleChange": "A mão arrasta o papel",
                   "consequence": "O portal ocupa a abertura", "framingReason": "A borda permanece no eixo"}
    intent_payload = {"expectation": "Abrir o papel", "discovery": "Aparece o portal",
                      "evidenceToSee": "Borda revela o portal", "viewingQuestion": "O que surgiu?"}
    intent = SceneDirectionIntent.model_validate({**intent_payload, "motionProgression": progression})
    assert "motionProgression" not in SceneDirectionIntent.model_validate(intent_payload).model_dump(by_alias=True)
    guided = {**scene, "directionIntent": intent.model_dump(by_alias=True),
              "proofWindows": [{"startFrame": 4, "endFrame": 15}]}
    right_card = SimpleNamespace(timeline_item_ids=["right"])
    join = timeline_editorial.continuity_view(timeline, items, [card, right_card],
                                             [guided, {**scene, "cardId": "portal"}])["joins"][0]
    assert join["outgoingScenes"][0]["motionProgression"] == progression
    assert join["outgoingScenes"][0]["proofWindows"] == guided["proofWindows"]
    assert join["issues"] == ["join_motion_progression_unrecorded"]


def test_comparison_pause_reports_half_open_gaps_without_double_counting():
    pause = SceneEditorialPause(mode="comparison", question_marker_id="question", resume_marker_id="resume")
    events = {"question": {"frame": 50, "issue": None}, "resume": {"frame": 80, "issue": None}}
    windows = [{"startFrame": first, "endFrame": last} for first, last in [(40, 60), (54, 60), (62, 70), (70, 80)]]
    view = timeline_editorial.review_pause(pause, events, windows, proof=45, answer=85, hold=None)
    assert view["status"] == "needs_review"
    assert view["issues"] == ["pause_comparison_evidence_gap"]
    assert view["gaps"] == [{"startFrame": 60, "endFrame": 62}]
    assert view["mappedEvidenceFrames"] == 28
    windows.append({"startFrame": 60, "endFrame": 62})
    view = timeline_editorial.review_pause(pause, events, windows, proof=45, answer=80, hold=None)
    assert view["status"] == "mapped" and view["gaps"] == []
    assert view["mappedEvidenceFrames"] == 30
    after_early_answer = timeline_editorial.review_pause(pause, events, windows, proof=45, answer=79, hold=None)
    assert after_early_answer["issues"] == ["pause_answer_before_resume"]


def test_anticipation_checks_preparation_instead_of_requiring_proof_during_pause():
    pause = SceneEditorialPause(mode="anticipation", question_marker_id="question", resume_marker_id="resume")
    events = {"question": {"frame": 50, "issue": None}, "resume": {"frame": 80, "issue": None}}
    windows = [{"startFrame": 30, "endFrame": 45}]
    view = timeline_editorial.review_pause(pause, events, windows, proof=40, answer=95, hold=5)
    assert view["status"] == "mapped"
    assert view["mappedPreparationFrames"] == 5
    assert timeline_editorial.review_pause(pause, events, windows, proof=41, answer=95, hold=5)["issues"] == [
        "pause_preparation_too_short",
    ]
    assert timeline_editorial.review_pause(pause, events, [], proof=41, answer=95, hold=5)["issues"] == [
        "pause_evidence_unmapped",
    ]
    invalid = timeline_editorial.review_pause(pause, {"question": events["question"]}, windows, 40, 95, 5)
    assert invalid["status"] == "unresolved" and invalid["issues"] == ["pause_resume_unresolved"]


def test_first_viewing_only_counts_independent_audience_and_latest_reply_per_window():
    base = {"revision": 1, "startFrame": 10, "endFrame": 100,
            "firstViewing": {"cardId": "scene", "source": "viewer", "audienceFamiliarity": "unfamiliar"}}
    results = timeline_direction.summarize_first_viewings([
        {**base, "reviewer": "one", "beforeAnswer": True, "understood": True, "recognizedProof": True},
        {**base, "reviewer": "one", "beforeAnswer": False, "understood": False},
        {**base, "reviewer": "two", "beforeAnswer": True, "understood": True},
        {**base, "reviewer": "editor", "firstViewing": {**base["firstViewing"], "source": "editor_audit"}},
    ])
    assert results[0]["unfamiliarViewers"] == 2
    assert results[0]["recognizedProof"] == results[0]["understoodBeforeAnswer"] == 1


ARCHIVE_CASES = [
    pytest.param("clicko-startups-motion/startups-motion.mp4", 30, 12, 24, 21, 24,
                 "A grade registra 3 e depois 14 vendas.", "A causa do aumento permanece aberta.", id="startups-inicial"),
    pytest.param("startups-claude-independente/releitura-motion/startup-motion.mp4", 30, 13, 23, 16, 20,
                 "O gráfico sobe depois de duas mudanças.", "Ainda não sabemos qual das duas causou a alta.",
                 id="startups-releitura"),
    pytest.param("clicko-motion-narrativo/recuperar-versao/som/volta.mp4", 36, 28, 33, 29, None,
                 "O orçamento volta na mesma região que vimos vazia.", "", id="volta"),
    pytest.param("meu-isp-motion/meuisp-hotspot.mp4", 54, 7, 13, 11, None,
                 "A lista no celular exibe a rede nova.", "A imagem comprova a aparição, não o desempenho.", id="hotspot"),
]


@pytest.mark.parametrize("relative,duration,start,end,proof,answer,description,limit", ARCHIVE_CASES)
def test_editorial_contract_on_existing_cuts(
    monkeypatch, tmp_path, relative, duration, start, end, proof, answer, description, limit,
):
    auth = setup(monkeypatch, tmp_path)
    archive = os.getenv("CLICKO_PROFESSIONAL_ARCHIVE")
    if archive:
        media = (Path(archive) / relative).read_bytes()
    else:
        # The regular suite tests routing against a stored fixture. The local
        # archive run exercises the real evidence window probe as well.
        from app.routers import studio_direction

        media = b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2"
        monkeypatch.setattr(studio_direction.sequence_review, "probe_window", lambda *_: None)

    with TestClient(app) as client:
        doc = new_document(client, auth)
        base = f"/api/v1/studios/v1/video/documents/{doc['documentId']}"
        reply = client.post(base + "/assembly-materials/attach", headers=keyed(auth, "editorial-attach"),
                            data={"title": "Corte existente"}, files={"file": ("corte.mp4", media, "video/mp4")})
        assert reply.status_code == 201, reply.text
        asset = reply.json()["asset"]["id"]
        revision = reply.json()["document"]["revision"]
        markers = [{"id": "proof", "itemId": "cut", "itemFrame": proof * 30,
                    "frame": proof * 30, "label": "Prova localizada"}]
        if answer is not None:
            markers.append({"id": "answer", "frame": answer * 30, "label": "Resposta"})
        timeline = {"durationFrames": duration * 30, "frameRate": {"numerator": 30, "denominator": 1}, "tracks": [
            {"id": "picture", "kind": "video", "clips": [
                {"id": "cut", "assetId": asset, "timeline": {"startFrame": 0, "durationFrames": duration * 30}},
            ]},
            {"id": "events", "kind": "marker", "markers": markers},
        ]}
        saved = client.put(base + "/timeline", headers=keyed(auth, "editorial-init"),
                           json={"expectedRevision": revision, "timeline": timeline})
        assert saved.status_code == 200, saved.text
        card_id = str(uuid4())
        card = {
            "id": card_id, "title": "Prova da cena", "visualProof": description, "evidenceClock": "cut",
            "evidence": {"assetId": asset, "startMs": start * 1000, "endMs": end * 1000},
            "timelineItemIds": ["cut"], "proofHoldFrames": 20,
            "editorialDecision": {"familiarState": "Primeiro estado conhecido", "openQuestion": "O que mudou?",
                                  "inferenceLimit": limit, "proofMarkerId": "proof",
                                  "answerMarkerId": "answer" if answer is not None else None},
        }
        added = client.put(base + "/direction/scene-cards", headers=auth,
                           json={"expectedRevision": saved.json()["revision"], "card": card})
        assert added.status_code == 200, added.text
        url = base + "/timeline/editorial"
        assert client.get(url, headers=headers(module="create-video", client="foreign-editorial")).status_code == 404
        view = client.get(url, headers=auth, params={"card_id": card_id})
        assert view.status_code == 200, view.text
        scene = view.json()["scenes"][0]
        assert scene["proofFrame"] == proof * 30
        assert scene["proofWindows"] == [{"itemId": "cut", "startFrame": start * 30, "endFrame": end * 30}]
        assert scene["decision"]["inferenceLimit"] == limit
        assert scene["issues"] == []
        guide = client.get(url, headers=auth, params={"guide_id": "sol/pausa-e-revelacao"}).json()
        assert "56–65 s" in guide["text"]

        update = {key: value for key, value in card.items() if key != "editorialDecision"}
        kept = client.put(base + "/direction/scene-cards", headers=auth, json={
            "expectedRevision": added.json()["revision"], "card": {**update, "direction": "Conferir a leitura"},
        })
        assert kept.status_code == 200, kept.text
        assert client.get(url, headers=auth).json()["scenes"][0]["decision"] == scene["decision"]
        report = base + "/timeline/report"
        observation = {
            "revision": kept.json()["revision"], "startFrame": start * 30,
            "endFrame": (max(end, answer + 1) if answer is not None else end) * 30,
            "reviewer": "auditoria", "topic": "Revisão de sequência", "change": description, "proof": description,
            "firstViewing": {"cardId": card_id, "source": "editor_audit", "audienceFamiliarity": "unfamiliar",
                             "expectation": "A tarefa teria uma consequência visível", "discoveryFrame": proof * 30},
        }
        review = client.post(report, headers=keyed(auth, "editorial-audit"), json=observation)
        assert review.status_code == 200, review.text
        assert review.json()["beforeAnswer"] is (True if answer is not None else None)
        assert client.get(report, headers=auth).json()["firstViewingResults"] == []
        bad = {**observation, "firstViewing": {**observation["firstViewing"], "discoveryFrame": 0}}
        assert client.post(report, headers=keyed(auth, "editorial-bad-window"), json=bad).status_code == 422

        moved = client.put(base + "/timeline", headers=keyed(auth, "editorial-shortened"),
                           json={"expectedRevision": kept.json()["revision"], "changes": [{
                               "trackId": "picture", "itemId": "cut",
                               "changes": {"timeline": {"durationFrames": proof * 30 + 4}},
                           }]})
        assert moved.status_code == 200, moved.text
        assert "proof_reading_time_short" in client.get(url, headers=auth).json()["scenes"][0]["issues"]
