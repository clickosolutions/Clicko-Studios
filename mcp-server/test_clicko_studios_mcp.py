"""Offline checks of the Clicko Studios MCP bridge and timeline tools."""

import asyncio
import importlib
import sys
from pathlib import Path

import jwt
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
KEY = "k" * 48


@pytest.fixture
def server(monkeypatch):
    monkeypatch.setenv("CLICKO_STUDIOS_BRIDGE_SECRET", KEY)
    monkeypatch.delenv("CLICKO_MCP_STUDIOS_ORIGIN", raising=False)
    import clicko_studios_mcp

    return importlib.reload(clicko_studios_mcp)


def test_bridge_token_is_short_lived_and_scoped_to_video(server):
    claims = jwt.decode(server.bridge_token(), KEY, algorithms=["HS256"], audience="clicko-studios", issuer="clicko-governance")
    assert claims["type"] == "studio_bridge" and claims["module"] == "create-video"
    assert claims["workspaceId"] == "ws-dev-clicko" and claims["clientId"] == "client-ws-dev-clicko"
    assert claims["exp"] - claims["iat"] == 60


def test_art_study_preserves_zero_time_and_decision(server, monkeypatch):
    monkeypatch.setattr(server, "call", lambda method, path, **kwargs: (method, path, kwargs))
    assert server.consultar_estudo_de_arte("sol", "expectativa", 0) == (
        "GET", "/studios/v1/video/art-studies/sol", {"params": {"decision": "expectativa", "at_ms": 0}})


def test_motion_guide_search_reaches_the_shared_catalog(server, monkeypatch):
    monkeypatch.setattr(server, "call", lambda method, path, **kwargs: (method, path, kwargs))
    assert server.consultar_repertorio_motion("oclusão") == (
        "GET", "/studios/v1/video/motion-guides", {"params": {"query": "oclusão"}})


def test_only_loopback_studios_origins_are_accepted(server):
    server.assert_loopback("http://127.0.0.1:8018")
    server.assert_loopback("http://localhost:8018/")
    for origin in ("https://127.0.0.1:8018", "http://studios.example.com", "http://127.0.0.1:8018/api", "http://10.0.0.2:8018"):
        with pytest.raises(RuntimeError):
            server.assert_loopback(origin)


def test_short_bridge_key_is_refused(server, monkeypatch):
    monkeypatch.setenv("CLICKO_STUDIOS_BRIDGE_SECRET", "curta")
    with pytest.raises(RuntimeError):
        server.bridge_token()


def test_paid_claude_operation_is_not_forwarded(server, monkeypatch):
    monkeypatch.setattr(server, "call", lambda *args, **kwargs: pytest.fail("não deveria chamar a API"))
    with pytest.raises(server.StudiosError):
        server.executar_direcao("doc", {"operation": "claude"})


def test_tools_are_published(server):
    names = {tool.name for tool in asyncio.run(server.server.list_tools())}
    assert {"status", "criar_projeto", "enviar_material", "ver_quadro", "analisar_material", "executar_direcao",
            "montar_video", "baixar_arquivo", "salvar_montagem", "salvar_ficha_cena", "mixar_ficha_de_som",
            "restaurar_ficha_de_som", "inspecionar_audio", "importar_referencia_da_cena", "cotar_efeito_sonoro",
            "gerar_efeito_sonoro", "buscar_musica_licenciavel", "registrar_musica_licenciada", "cotar_musica",
            "compor_musica", "consultar_timeline", "editar_timeline", "previa_timeline", "comparar_timeline",
            "exportar_timeline", "consultar_trabalho", "cancelar_trabalho", "relatorio_edicao",
            "registrar_avaliacao_edicao", "buscar_materiais_de_cena", "simular_emenda",
            "consultar_comparacoes_timeline", "baixar_timeline_editavel",
            "consultar_direcao_editorial", "salvar_trecho_roteiro", "consultar_decupagem_cena",
            "salvar_decupagem_cena", "consultar_producao_cena", "medir_pausa_sonora",
            "preparar_superficie_chroma"} <= names


def test_automatic_audio_search_tries_commons_when_local_rights_are_unknown(server, monkeypatch):
    calls = []

    def reply(method, path, **kwargs):
        calls.append((method, path.rsplit("/", 1)[-1]))
        if method == "GET":
            return {"items": [{"rightsStatus": "unknown"}]}
        assert kwargs["json_body"] == {"gap": "vento", "media": "audio"}
        return {"items": [{"title": "Wind"}]}

    monkeypatch.setattr(server, "call", reply)
    result = server.buscar_audio("doc", "vento", "automatica")
    assert result["externalReferences"] == [{"title": "Wind"}]
    assert calls == [("GET", "sound-materials"), ("POST", "scene-reference-search")]


@pytest.mark.parametrize("options,mode", [({}, "motion"), ({"modo": "montagem"}, "montagem")])
def test_new_projects_default_to_motion_but_can_select_assembly(server, monkeypatch, options, mode):
    def reply(method, path, **kwargs):
        if method == "GET":
            assert path == "/studios/v1/bridge/session"
            return {"workspace": {"id": "workspace"}}
        assert (method, path) == ("POST", "/studios/v1/documents")
        composition = kwargs["json_body"]["composition"]
        assert composition["narrative"] == {"assemblyEngine": "moneyprinterturbo", "editingMode": mode}
        assert composition["mediaTimeline"]["frameRate"] == {"numerator": 30, "denominator": 1}
        return {"documentId": "doc", "revision": 1, "title": "Pistas"}

    monkeypatch.setattr(server, "call", reply)
    assert server.criar_projeto("Pistas", "Explicar", "Iniciantes", "Virada", **options)["editingMode"] == mode


def test_timeline_consult_and_patch_preserve_expected_revision_and_key(server, monkeypatch):
    calls = []
    changes = [{"trackId": "video", "itemId": "logo", "changes": {"timeline": {"startFrame": 25}}}]

    def reply(method, path, **kwargs):
        calls.append((method, path, kwargs))
        if method == "GET":
            return {"documentId": "doc", "revision": 3, "mode": "motion", "materials": [{"assetId": "logo"}]}
        assert kwargs["json_body"] == {"expectedRevision": 3, "changes": changes}
        assert kwargs["request_key"] == "alteracao-003"
        return {"documentId": "doc", "revision": 4}

    monkeypatch.setattr(server, "call", reply)
    snapshot = server.consultar_timeline("doc")
    assert snapshot["materials"] == [{"assetId": "logo"}]
    for _ in range(2):
        assert server.editar_timeline("doc", snapshot["revision"], alteracoes=changes, chave="alteracao-003") == {
            "documentId": "doc", "revision": 4, "requestKey": "alteracao-003",
        }
    with pytest.raises(server.StudiosError, match="Escolha uma ação"):
        server.editar_timeline("doc", 3, alteracoes=changes, restaurar_revisao=2)
    assert [(method, path) for method, path, _ in calls] == [
        (method, "/studios/v1/video/documents/doc/timeline") for method in ("GET", "PUT", "PUT")
    ]


@pytest.mark.parametrize("choice,body", [
    ({"restaurar_revisao": 2}, {"restoreRevision": 2}),
    ({"previa_escolhida": "job-b"}, {"previewJobId": "job-b"}),
])
def test_only_explicit_choice_restores_or_promotes(server, monkeypatch, choice, body):
    def reply(method, path, **kwargs):
        assert (method, path) == ("PUT", "/studios/v1/video/documents/doc/timeline")
        assert kwargs["json_body"] == {"expectedRevision": 7, **body}
        return {"revision": 8}

    monkeypatch.setattr(server, "call", reply)
    assert server.editar_timeline("doc", 7, **choice)["revision"] == 8


def test_compare_keeps_one_revision_and_window_with_separate_stable_keys(server, monkeypatch):
    requests = []
    polls = []
    changes = [{"trackId": "video", "itemId": "logo", "changes": {"timeline": {"startFrame": 25}}}]

    def start(method, path, **kwargs):
        assert (method, path) == ("POST", "/studios/v1/video/documents/doc/render-jobs")
        requests.append(kwargs)
        variant = "B" if "changes" in kwargs["json_body"]["preview"] else "A"
        return {"id": variant, "status": "queued"}

    def finish(job_id, _seconds):
        assert len(requests) % 2 == 0
        polls.append(job_id)
        return {"id": job_id, "status": "succeeded", "result": {"assetId": "preview-" + job_id}}

    monkeypatch.setattr(server, "call", start)
    monkeypatch.setattr(server, "wait_job", finish)
    for _ in range(2):
        result = server.comparar_timeline("doc", 7, 15, 75, changes, chave="comparacao-01")
        assert result["alternatives"]["A"]["assetId"] == "preview-A"
        assert result["alternatives"]["B"]["assetId"] == "preview-B"
    assert polls == ["A", "B", "A", "B"]
    assert requests[:2] == requests[2:]
    first, second = requests[:2]
    assert first["request_key"] != second["request_key"]
    window = {"startFrame": 15, "endFrame": 75}
    pair = result["comparisonId"]
    assert first["json_body"] == {"expectedRevision": 7, "preview": {**window, "comparisonId": pair, "side": "A"}}
    assert second["json_body"] == {"expectedRevision": 7, "preview": {**window, "changes": changes,
                                                                      "comparisonId": pair, "side": "B"}}


def test_professional_edit_simulation_and_comparison_share_operations(server, monkeypatch):
    calls = []
    edits = [{"kind": "ripple", "trackId": "v1", "itemId": "a", "edge": "out", "deltaFrames": -4}]

    def reply(method, path, **kwargs):
        calls.append((method, path, kwargs))
        if path.endswith("/render-jobs"):
            return {"id": kwargs["json_body"]["preview"]["side"], "status": "queued"}
        return {"revision": 7}

    monkeypatch.setattr(server, "call", reply)
    root = "/studios/v1/video/documents/doc/timeline"
    assert server.simular_emenda("doc", 7, edits)["revision"] == 7
    assert calls[0] == ("POST", root + "/simulate", {"json_body": {"expectedRevision": 7, "operations": edits}})
    server.editar_timeline("doc", 7, operacoes=edits, chave="emenda-0001")
    assert calls[1][2]["json_body"] == {"expectedRevision": 7, "operations": edits}
    pair = server.comparar_timeline("doc", 7, 0, 180, operacoes_b=edits, ficha_som_id="sound-scene",
                                    aguardar_segundos=0, chave="emenda-ab01")
    assert pair["alternatives"]["B"]["jobId"] == "B"
    assert calls[2][2]["json_body"]["preview"]["soundSceneId"] == "sound-scene"
    assert calls[3][2]["json_body"]["preview"] == {"startFrame": 0, "endFrame": 180, "operations": edits,
                                                      "soundSceneId": "sound-scene",
                                                      "comparisonId": pair["comparisonId"], "side": "B"}
    server.consultar_comparacoes_timeline("doc", pair["comparisonId"])
    assert calls[4] == ("GET", root + "/comparisons/" + pair["comparisonId"], {})
    with pytest.raises(server.StudiosError, match="Escolha alteracoes ou operacoes"):
        server.previa_timeline("doc", 7, 0, 30, alteracoes=[{}], operacoes=edits)


def test_sequence_audio_roles_are_forwarded_with_the_selected_revision(server, monkeypatch):
    def reply(method, path, **kwargs):
        assert method == "POST" and path.endswith("/scene-cards/cena/sound/render")
        assert kwargs["json_body"]["expectedRevision"] == 7
        assert kwargs["json_body"]["timelineAudioRoles"] == {"dialogue": "voice", "bed": "music"}
        return {"status": "succeeded"}

    monkeypatch.setattr(server, "call", reply)
    assert server.mixar_ficha_de_som("doc", "cena", revisao=7, faixas_timeline={"dialogue": "voice", "bed": "music"})


def test_editable_export_is_streamed_to_the_requested_destination(server, monkeypatch, tmp_path):
    import contextlib
    import httpx

    @contextlib.contextmanager
    def stream(method, url, **kwargs):
        assert method == "GET"
        assert url.endswith("/studios/v1/video/documents/doc/timeline/exports/job/interchange")
        assert not kwargs["follow_redirects"]
        yield httpx.Response(200, content=b"interchange", request=httpx.Request(method, url))

    monkeypatch.setattr(server.httpx, "stream", stream)
    result = server.baixar_timeline_editavel("doc", "job", str(tmp_path))
    assert result["mediaType"] == "application/zip"
    assert (tmp_path / "sequencia-clicko.zip").read_bytes() == b"interchange"


def test_compare_keeps_submitted_job_when_other_admission_fails(server, monkeypatch):
    changes = [{"trackId": "video", "itemId": "missing", "changes": {"timeline": {"startFrame": 5}}}]

    def reply(method, _path, **kwargs):
        assert method == "POST"
        if "changes" in kwargs["json_body"]["preview"]:
            raise server.StudiosError("track_item_not_found")
        return {"id": "job-a", "status": "queued"}

    monkeypatch.setattr(server, "call", reply)
    variants = server.comparar_timeline("doc", 3, 0, 30, changes, aguardar_segundos=0)["alternatives"]
    assert variants["A"]["jobId"] == "job-a"
    assert variants["B"]["status"] == "submission_error"


def test_report_records_factual_responses_by_revision_and_window(server, monkeypatch):
    requests = []

    def reply(method, path, **kwargs):
        requests.append((method, path, kwargs))
        if method == "GET":
            return {"observations": [{"reviewer": "pessoa 1"}]}
        return {"reviewId": "review-1"}

    monkeypatch.setattr(server, "call", reply)
    receipt = server.registrar_avaliacao_edicao("doc", 4, 30, 60, "pessoa 1", "Café", "Escureceu", "Xícara",
                                               compreendeu=False, chave="escuta-0001")
    assert receipt == {"reviewId": "review-1", "requestKey": "escuta-0001"}
    assert server.relatorio_edicao("doc")["observations"] == [{"reviewer": "pessoa 1"}]
    path = "/studios/v1/video/documents/doc/timeline/report"
    assert requests == [("POST", path, {"request_key": "escuta-0001", "json_body": {
        "revision": 4, "startFrame": 30, "endFrame": 60, "reviewer": "pessoa 1", "topic": "Café",
        "change": "Escureceu", "proof": "Xícara", "understood": False,
    }}), ("GET", path, {})]


def test_editorial_review_and_listening_choices_use_project_and_variant(server, monkeypatch):
    calls = []

    def reply(method, path, **kwargs):
        calls.append((method, path, kwargs))
        if method == "POST":
            return {"id": f"job-{len(calls)}", "status": "queued"}
        return {"scenes": []}

    monkeypatch.setattr(server, "call", reply)
    server.consultar_direcao_editorial("doc", cena_id="scene", render_job_id="job")
    docs = "/studios/v1/video/documents/doc"
    assert calls[0] == ("GET", docs + "/timeline/editorial",
                        {"params": {"card_id": "scene", "render_job_id": "job"}})
    server.comparar_timeline("doc", 4, 0, 120, ficha_som_id="scene", aguardar_segundos=0,
                            escolha_som_a={"roles": ["voice"]}, escolha_som_b={"roles": ["voice", "music"]})
    assert [entry[2]["json_body"]["preview"]["soundChoice"]["roles"] for entry in calls[1:]] == [
        ["voice"], ["voice", "music"],
    ]

def test_export_and_cancel_use_existing_job_api_without_preview_or_null_reason(server, monkeypatch):
    requests = []

    def reply(method, path, **kwargs):
        requests.append((method, path, kwargs["json_body"]))
        return {"id": "job-1", "status": "queued" if path.endswith("render-jobs") else "cancelled"}

    monkeypatch.setattr(server, "call", reply)
    assert server.exportar_timeline("doc", 2, aguardar_segundos=0)["jobId"] == "job-1"
    assert server.cancelar_trabalho("job-1")["status"] == "cancelled"
    assert requests == [
        ("POST", "/studios/v1/video/documents/doc/render-jobs", {"expectedRevision": 2}),
        ("POST", "/studios/v1/jobs/job-1/cancel", {}),
    ]


def test_image_upload_is_scoped_to_the_project_and_linked(server, monkeypatch, tmp_path):
    source = tmp_path / "marca.png"
    source.write_bytes(b"mock-image-upload")
    calls = []

    def reply(method, path, **kwargs):
        calls.append((method, path))
        if method == "GET":
            return {"workspaceId": "workspace-doc", "revision": 3, "assets": []}
        if method == "POST":
            assert kwargs["data"] == {"title": "Marca", "workspace_id": "workspace-doc", "tags": "studio,source"}
            name, _, mime = kwargs["files"]["file"]
            assert (name, mime) == ("marca.png", "image/png")
            return {"id": "brand", "mediaType": mime, "checksumSha256": "a" * 64}
        assert kwargs["json_body"]["expectedRevision"] == 3
        assert kwargs["json_body"]["document"]["assets"][0]["id"] == "brand"
        return {"revision": 4}

    monkeypatch.setattr(server, "call", reply)
    assert server.enviar_material("doc", str(source), "Marca")["revision"] == 4
    assert calls == [("GET", "/studios/v1/documents/doc"), ("POST", "/assets/upload"),
                     ("GET", "/studios/v1/documents/doc"), ("PUT", "/studios/v1/documents/doc")]


def test_video_upload_returns_probe_scoped_to_the_project(server, monkeypatch, tmp_path):
    source = tmp_path / "tomada.mp4"
    source.write_bytes(b"mock-video-upload")
    probe = {"assetId": "clip", "durationSeconds": 4, "streams": [{"codec_type": "video", "width": 1080}]}

    def reply(method, path, **kwargs):
        if method == "POST":
            assert path == "/studios/v1/video/documents/doc/assembly-materials"
            return {"id": "clip", "mediaType": "video/mp4", "checksumSha256": "b" * 64}
        if path == "/studios/v1/documents/doc":
            return {"workspaceId": "workspace-doc", "revision": 4, "assets": [{"id": "clip"}]}
        assert path == "/studios/v1/video/assets/clip/probe"
        assert kwargs["params"] == {"workspace_id": "workspace-doc"}
        return probe

    monkeypatch.setattr(server, "call", reply)
    assert server.enviar_material("doc", str(source))["probe"] == probe
