"""Offline checks of the Clicko Studios MCP server: token scope, loopback guard and tool list."""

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
            "compor_musica"} <= names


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
