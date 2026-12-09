"""Clicko Studios MCP server: edit and export videos from an MCP client, with no paid model API.

The MCP client (Claude Code, Claude Desktop) does the editorial reasoning. This server
exposes the local Studios API: projects, materials, motion timelines, preview and
revision tools, direction operations and the FFmpeg export. The paid `claude` direction operation is not
exposed: the client itself is the director.

Scope and identity. The server talks only to a loopback Studios API and signs a
short-lived bridge token with the local bridge key, as the Express server does. By
default it acts as the local DEV identity (`ws-dev-clicko`), so projects created here
show up in the app at http://127.0.0.1:3018. Run it only on the machine that runs
the Studios; whoever holds the bridge key can act in that workspace.

Environment:
  CLICKO_MCP_STUDIOS_ORIGIN    Studios API (default http://127.0.0.1:8018, `npm run dev:local`)
  CLICKO_STUDIOS_BRIDGE_SECRET bridge key; default: .codex-runtime/clicko-dev/bridge-key
  CLICKO_MCP_WORKSPACE_ID / CLICKO_MCP_CLIENT_ID / CLICKO_MCP_USER_ID  identity override
  CLICKO_MCP_ROLE              Owner (default), Admin or Member
"""

from __future__ import annotations

import hashlib
import json
import mimetypes
import os
import shutil
import subprocess
import tempfile
from contextlib import ExitStack
import time
import uuid
from pathlib import Path
from typing import Any, Literal
from urllib.parse import quote, urlsplit

import httpx
import jwt
from mcp.server import MCPServer
from mcp.server.mcpserver import Image
from mcp.server.mcpserver.exceptions import ToolError

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = os.getenv("CLICKO_MCP_STUDIOS_ORIGIN", "http://127.0.0.1:8018").rstrip("/")
API = ORIGIN + "/api/v1"
IDENTITY = {
    "workspaceId": os.getenv("CLICKO_MCP_WORKSPACE_ID", "ws-dev-clicko"),
    "clientId": os.getenv("CLICKO_MCP_CLIENT_ID", "client-ws-dev-clicko"),
    "sub": os.getenv("CLICKO_MCP_USER_ID", "usr-dev-clicko"),
    "role": os.getenv("CLICKO_MCP_ROLE", "Owner"),
}
MAX_UPLOAD_BYTES = 1024**3
FPS = 30
TERMINAL_JOB_STATES = {"succeeded", "failed", "cancelled", "dead_letter"}
EditorialRole = Literal["contexto", "acao", "comparacao", "consequencia", "revelacao", "retorno"]


def assert_loopback(origin: str) -> None:
    """The bridge token is self-signed; it must never leave this machine."""
    parts = urlsplit(origin)
    if parts.scheme != "http" or parts.hostname not in {"127.0.0.1", "localhost"} or parts.path not in {"", "/"}:
        raise RuntimeError("CLICKO_MCP_STUDIOS_ORIGIN precisa ser http://127.0.0.1:<porta> ou http://localhost:<porta>.")


def bridge_secret() -> str:
    configured = os.getenv("CLICKO_STUDIOS_BRIDGE_SECRET")
    if configured:
        secret = configured
    else:
        local = ROOT / ".codex-runtime" / "clicko-dev" / "bridge-key"
        if not local.is_file():
            raise RuntimeError("Chave da ponte não encontrada. Rode `npm run dev:local` uma vez ou defina CLICKO_STUDIOS_BRIDGE_SECRET.")
        secret = local.read_text(encoding="utf-8").strip()
    if len(secret) < 32:
        raise RuntimeError("Chave da ponte inválida (menos de 32 caracteres).")
    return secret


def bridge_token() -> str:
    if IDENTITY["role"] not in {"Owner", "Admin", "Member"}:
        raise RuntimeError("CLICKO_MCP_ROLE deve ser Owner, Admin ou Member.")
    now = int(time.time())
    payload = {
        "iss": "clicko-governance", "aud": "clicko-studios", "type": "studio_bridge",
        "sub": IDENTITY["sub"], "workspaceId": IDENTITY["workspaceId"], "clientId": IDENTITY["clientId"] or None,
        "module": "create-video", "name": "Clicko MCP", "workspaceName": "Clicko",
        "allowedModules": ["create-image", "create-video"], "role": IDENTITY["role"],
        "iat": now, "exp": now + 60,
    }
    return jwt.encode(payload, bridge_secret(), algorithm="HS256")


class StudiosError(ToolError):
    pass


def operation_key(provided: str | None = None) -> str:
    if provided is None:
        return "mcp-" + uuid.uuid4().hex
    if not 8 <= len(provided) <= 128 or not all("!" <= char <= "~" for char in provided):
        raise StudiosError("A chave exige de 8 a 128 caracteres ASCII, sem espaços.")
    return provided


def call(method: str, path: str, *, json_body: Any = None, files: Any = None, data: Any = None,
         params: Any = None, idempotent: bool = False, request_key: str | None = None,
         raw: bool = False, timeout: float = 120) -> Any:
    assert_loopback(ORIGIN)
    headers = {"Authorization": "Bearer " + bridge_token()}
    if request_key is not None or idempotent:
        headers["Idempotency-Key"] = operation_key(request_key)
    try:
        response = httpx.request(method, API + path, headers=headers, json=json_body, files=files, data=data,
                                 params=params, timeout=timeout, follow_redirects=False)
    except httpx.HTTPError as error:
        raise StudiosError(f"API dos Studios indisponível em {ORIGIN}. Rode `npm run dev:local`. ({error})") from error
    if response.status_code >= 400:
        try:
            detail = response.json().get("detail", response.text)
        except ValueError:
            detail = response.text
        raise StudiosError(f"{method} {path} → {response.status_code}: {json.dumps(detail, ensure_ascii=False)[:1500]}")
    if raw:
        return response
    return response.json() if response.content else None


def document(document_id: str) -> dict:
    return call("GET", f"/studios/v1/documents/{document_id}")


def wait_job(job_id: str, timeout_s: float) -> dict:
    deadline = time.monotonic() + timeout_s
    while True:
        job = call("GET", f"/studios/v1/jobs/{job_id}")
        remaining = deadline - time.monotonic()
        if job["status"] in TERMINAL_JOB_STATES or remaining <= 0:
            return job
        time.sleep(min(1.5, remaining))


def wait_revision(document_id: str, revision_id: str, timeout_s: float) -> dict:
    deadline = time.monotonic() + timeout_s
    while True:
        items = call("GET", f"/studios/v1/video/documents/{document_id}/direction")["items"]
        row = next((item for item in items if item["id"] == revision_id), None)
        if row is None:
            raise StudiosError("Revisão não encontrada no histórico recente.")
        if row["status"] not in {"queued", "running", "cancel_requested"} or time.monotonic() > deadline:
            return row
        time.sleep(1.5)


server = MCPServer(
    name="clicko-studios",
    title="Clicko Studios",
    instructions=(
        "Você dirige os vídeos na Clicko. Confira status e abra o projeto. Novos projetos usam a timeline de motion. "
        "Use consultar_timeline para achar camadas, marcadores, materiais e a revisão base. "
        "Antes de compor, consulte timeline.visualDirection no status e artReview em consultar_timeline. "
        "Use consultar_direcao_editorial para revisar a continuidade dos cortes e consultar_repertorio_motion por problema. "
        "Use as fichas para escolher o tratamento visual. Compare materiais e quadros reais entre planos, "
        "reveja a sequência em movimento e registre o motivo da escolha antes de entregar. "
        "Na decupagem, defina o que a pessoa reconhece, o que muda em quadro, o que comprova essa mudança "
        "e quanto tempo a prova precisa ficar visível. Registre os materiais e os eventos na ficha de cena. "
        "Use consultar_direcao_editorial para conferir a evidência e os tempos da prova, do texto e da resposta. "
        "As fichas da Sol explicam as decisões com trechos da referência. Use-as conforme o problema da cena. "
        "Use editar_composicao_cena para dirigir câmera, fundo, objeto, texto, máscara e luz em camadas."
        " Vincule compositionRevisionId ao clipe e compare duas revisões da mesma ação. "
        " Preserve a identidade do objeto ao mudar enquadramento, aproxime para mostrar a prova e volte à consequência. "
        " Use uma tomada em movimento sob a arte transparente quando gesto real fizer parte da história. "
        "Escolha o que o motivo da abertura passa a significar quando volta no final. "
        "Use simular_emenda para inspecionar o efeito de um corte profissional antes de salvar com editar_timeline. "
        "Em um conflito, releia a revisão e decida de novo. Compare as emendas na mesma janela com comparar_timeline. "
        "Confira a comparação no player do Estúdio, pela ferramenta consultar_comparacoes_timeline ou pelos quadros da prévia. "
        "Use ficha_de_som e mixar_ficha_de_som para dirigir voz, pausas, trilha e efeitos em camadas. "
        "Vincule som e destaque ao evento que devem acompanhar. Comece pela voz seca e deixe o ambiente vazio "
        "até surgir uma razão para usá-lo. Você escolhe a versão e solicita exportar_timeline. "
        "Registre a primeira exibição com a expectativa, o que a pessoa entendeu e o quadro em que percebeu a mudança. "
        "Use montar_video no fluxo de montagem rápida. As operações de timeline usam os quadros da timeline, "
        "e os recortes da montagem rápida usam quadros de origem a 30 fps."
    ),
)


@server.tool()
def status() -> dict:
    """Consulta a timeline, os renderizadores e os modos de intercâmbio antes de criar um projeto.

    Em timeline.sceneExchange.tools, files indica troca por arquivo. O aplicativo externo precisa
    estar disponível para a etapa de autoria. As opções local_queue e isolated_queue são do Blender.
    """
    session = call("GET", "/studios/v1/bridge/session")
    assembly = call("GET", "/studios/v1/video/assembly-capability")
    timeline = call("GET", "/studios/v1/video/capabilities")
    return {"origin": ORIGIN, "workspace": session.get("workspace"), "user": session.get("user"),
            "assembly": assembly, "timeline": timeline, "identity": IDENTITY}


def editing_mode(doc: dict) -> str:
    return (doc["composition"].get("narrative") or {}).get("editingMode") or "montagem"


@server.tool()
def listar_projetos() -> list[dict]:
    """Lista os projetos de vídeo do ambiente (ID, título, revisão e quantidade de materiais)."""
    workspace = call("GET", "/studios/v1/bridge/session")["workspace"]["id"]
    rows = call("GET", "/studios/v1/documents", params={"workspace_id": workspace})
    return [{"documentId": row["documentId"], "title": row["title"], "revision": row["revision"],
             "assemblyProject": (row["composition"].get("narrative") or {}).get("assemblyEngine") == "moneyprinterturbo",
             "editingMode": editing_mode(row),
             "assets": len(row.get("assets") or [])}
            for row in rows if row.get("contentType") == "video"]


@server.tool()
def criar_projeto(titulo: str, objetivo: str, publico: str, angulo: str,
                  proporcao: Literal["9:16", "16:9", "1:1"] = "9:16",
                  modo: Literal["motion", "montagem"] = "motion") -> dict:
    """Cria um projeto com timeline de motion. Escolha montagem para usar o fluxo rápido de clipes."""
    workspace = call("GET", "/studios/v1/bridge/session")["workspace"]["id"]
    width, height = {"9:16": (1080, 1920), "16:9": (1920, 1080), "1:1": (1080, 1080)}[proporcao]
    body = {
        "workspaceId": workspace, "title": titulo, "contentType": "video", "brandRevision": 1,
        "brief": {"objective": objetivo, "audience": publico, "angle": angulo, "format": "video"},
        "composition": {
            "pages": [{"id": "page-1", "width": width, "height": height, "safeArea": 48, "background": "#000000",
                       "durationMs": 15000, "layers": []}],
            "narrative": {"assemblyEngine": "moneyprinterturbo", "editingMode": modo},
            "tracks": [],
            "mediaTimeline": {"schemaVersion": "studio.media-timeline.v1", "frameRate": {"numerator": FPS, "denominator": 1},
                              "durationFrames": 450, "tracks": []},
        },
        "assets": [], "correlationId": "clicko-mcp",
    }
    created = call("POST", "/studios/v1/documents", json_body=body)
    return {"documentId": created["documentId"], "revision": created["revision"], "title": created["title"],
            "editingMode": modo}


@server.tool()
def ver_projeto(document_id: str) -> dict:
    """Mostra briefing, revisão e materiais vinculados. Para o inventário completo, use consultar_timeline."""
    doc = document(document_id)
    return {"documentId": doc["documentId"], "title": doc["title"], "revision": doc["revision"], "brief": doc["brief"],
            "assets": [{"assetId": item["id"], "mediaType": item.get("mediaType"), "checksum": item.get("checksum")}
                       for item in doc.get("assets") or []],
            "assemblyDraft": (doc["composition"].get("narrative") or {}).get("assemblyDraft"),
            "editingMode": editing_mode(doc)}


@server.tool()
def consultar_repertorio_motion(consulta: str = "", guia_id: str | None = None) -> dict:
    """Busca por problema de edição ou lê um guia com aplicação, motivo, limites e caminhos da Clicko."""
    params = {"query": consulta}
    if guia_id is not None:
        params["guide_id"] = guia_id
    return call("GET", "/studios/v1/video/motion-guides", params=params)


@server.tool()
def consultar_estudo_de_arte(referencia: str = "sol", decisao: str | None = None, tempo_ms: int | None = None) -> dict:
    """Lê o índice artístico, uma sequência por decisão ou o segundo que contém o instante solicitado."""
    params = {"decision": decisao, "at_ms": tempo_ms}
    return call("GET", "/studios/v1/video/art-studies/" + quote(referencia, safe=""),
                params={k: v for k, v in params.items() if v is not None})


@server.tool()
def consultar_timeline(document_id: str) -> dict:
    """Lê a edição, a revisão, os materiais, as fichas de cena e as capacidades deste projeto."""
    return call("GET", timeline_path(document_id))


@server.tool()
def consultar_direcao_editorial(document_id: str, cena_id: str | None = None,
                               render_job_id: str | None = None, guia_id: str | None = None) -> dict:
    """Confere prova, ordem de entrada, voz e retorno do motivo no corte salvo ou na alternativa A/B.

    Use guia_id para ler uma ficha da Sol com trechos, condições de uso editorial e perguntas de revisão.
    directionIntent guarda o que se esperava, o que deveria ser visto e a pergunta de primeira exibição.
    A passagem mostra motionProgression de cada lado e as janelas de prova. Compare a mudança prevista com o corte.
    Quando faltar prova, use materialSearch para buscar por função em buscar_materiais_de_cena.
    pauseReview cruza os marcadores da pergunta e da retomada com a janela de prova anotada no corte.
    Use gaps para localizar onde uma comparação perdeu evidência. A leitura da imagem cabe ao diretor.
    Datas, quadros e avisos servem para inspecionar decisões. Você escolhe o sentido e a edição.
    """
    params = {"card_id": cena_id, "render_job_id": render_job_id, "guide_id": guia_id}
    return call("GET", timeline_path(document_id) + "/editorial",
                params={key: value for key, value in params.items() if value is not None})


def timeline_path(document_id: str) -> str:
    return f"/studios/v1/video/documents/{quote(document_id, safe='')}/timeline"


@server.tool()
def consultar_folgas_emenda(document_id: str, revisao: int, faixa_id: str,
                            item_esquerdo_id: str, item_direito_id: str) -> dict:
    """Lê os quadros reais de folga de dois planos adjacentes na revisão indicada.

    rightHeadFrames limita dissolve/reveal antes do corte e leftTailFrames limita
    dissolve/reveal depois do corte. O dip_to_black usa os quadros visíveis de cada lado.
    """
    return call("GET", timeline_path(document_id) + "/transition-handles", params={
        "revision": revisao, "track_id": faixa_id,
        "left_item_id": item_esquerdo_id, "right_item_id": item_direito_id,
    })


@server.tool()
def simular_emenda(document_id: str, revisao: int, operacoes: list[dict]) -> dict:
    """Calcula a mudança da timeline sem salvar ou enfileirar uma prévia.

    Cada operação usa kind e campos camelCase. Exemplos:
    ripple {trackId, itemId, edge: in|out, deltaFrames, companionTracks?};
    roll {trackId, leftItemId, rightItemId, deltaFrames}; slip {trackId, itemId, deltaFrames};
    split {trackId, itemId, atFrame, newItemId}; split_audio {trackId, itemId, audioTrackId,
    newItemId, inDeltaFrames?, outDeltaFrames?}; insert {trackId, clip, ripple?, companionTracks?, allowOverlap?};
    delete {trackId, itemId, ripple?, companionTracks?}; replace {trackId, itemId, assetId, sourceStartMicroseconds?};
    slide {trackId, leftItemId, itemId, rightItemId, deltaFrames}. Use quadros da timeline. Um delta positivo
    aumenta a posição da borda. Inclua companionTracks quando as outras faixas devem acompanhar o ripple.

    set_transition {transition: {id, trackId, leftItemId, rightItemId,
    kind: dissolve|dip_to_black|reveal, beforeFrames, afterFrames, easing: linear|ease-in-out, mask?}}
    e remove_transition {transitionId} preservam o relógio da sequência e o áudio.
    Para reveal, mask = {direction: left_to_right|right_to_left|top_to_bottom|bottom_to_top,
    edgeAtCut?: 0.01–0.99, feather?: 0–0.20}. Use ao menos 1 quadro antes
    e 2 depois. edgeAtCut mede o avanço na direção da revelação, feather mede a
    fração do quadro usada para suavizar a borda.
    Consulte consultar_folgas_emenda para dimensionar dissolve e reveal.
    """
    if not operacoes:
        raise StudiosError("Informe pelo menos uma operação de emenda.")
    return call("POST", timeline_path(document_id) + "/simulate",
                json_body={"expectedRevision": revisao, "operations": operacoes})


@server.tool()
def editar_timeline(document_id: str, revisao: int, timeline: dict | None = None,
                    alteracoes: list[dict] | None = None, restaurar_revisao: int | None = None,
                    previa_escolhida: str | None = None, chave: str | None = None,
                    operacoes: list[dict] | None = None, sequencias: dict | None = None) -> dict:
    """Salva uma edição sobre a revisão lida em consultar_timeline.

    Envie exatamente uma opção: timeline completa com tracks, alteracoes [{trackId, itemId, changes}],
    operacoes (o mesmo contrato de simular_emenda), restaurar_revisao, previa_escolhida (jobId da alternativa)
    ou sequencias {sequences, instances}. Cada instância fixa sequenceId, revision, startFrame e durationFrames.
    Após um conflito, releia a edição.
    Em caso de repetição do mesmo pedido, preserve revisao e chave.

    Para preencher uma timeline vazia, mantenha schemaVersion e frameRate de consultar_timeline, e indique
    durationFrames e tracks. Trilhas video, overlay e audio usam clips [{id, assetId, timeline: {startFrame,
    durationFrames}}]. O recorte opcional source usa startMicroseconds e durationMicroseconds. Trilhas caption
    usam cues [{id, text, timeline: {startFrame, durationFrames}}]. Keyframes [{property, frame, value, easing}]
    usam o quadro local do item. Para associar um momento a um item, crie uma trilha marker com markers
    [{id, label, frame, itemId, itemFrame}]. frame é o quadro absoluto; itemFrame é local ao item.
    Para um título que acompanha um evento, use timeline {startFrame, durationFrames, eventId,
    eventOffsetFrames} no título. eventId é o ID do marcador; eventOffsetFrames pode antecipar o destaque.
    """
    choices = {"timeline": timeline, "changes": alteracoes, "restoreRevision": restaurar_revisao,
               "previewJobId": previa_escolhida, "operations": operacoes, "sequences": sequencias}
    edit = {name: value for name, value in choices.items() if value is not None}
    if len(edit) != 1:
        raise StudiosError("Escolha uma ação: timeline, alteracoes, operacoes, sequencias, restaurar_revisao ou previa_escolhida.")
    request_key = operation_key(chave)
    saved = call("PUT", timeline_path(document_id), idempotent=True,
                 request_key=request_key, json_body={"expectedRevision": revisao, **edit})
    return {**saved, "requestKey": request_key}


def start_timeline_job(document_id: str, body: dict, key: str) -> dict:
    return call("POST", f"/studios/v1/video/documents/{document_id}/render-jobs", json_body=body,
                idempotent=True, request_key=key)


def job_result(job: dict) -> dict:
    result = job.get("result")
    return {"jobId": job["id"], "status": job["status"], "progress": job.get("progress"),
            "assetId": (result or {}).get("assetId"), "result": result,
            "error": job.get("errorCode") and {"code": job["errorCode"], "message": job.get("errorMessage")}}


def timeline_job_result(job: dict, key: str, wait_seconds: float) -> dict:
    if wait_seconds > 0 and job["status"] not in TERMINAL_JOB_STATES:
        try:
            job = wait_job(job["id"], wait_seconds)
        except StudiosError as error:
            return {**job_result(job), "requestKey": key, "pollError": str(error)}
    return {**job_result(job), "requestKey": key}


def preview_body(revision: int, start: int, end: int, changes: list[dict] | None,
                 operations: list[dict] | None = None, sound_scene_id: str | None = None,
                 sound_track_roles: dict[str, str] | None = None, sound_choice: dict | None = None,
                 quality: Literal["draft", "detail"] = "draft") -> dict:
    if not 0 <= start < end:
        raise StudiosError("A janela exige quadro_inicial >= 0 e quadro_final > quadro_inicial.")
    preview = {"startFrame": start, "endFrame": end}
    if quality != "draft":
        preview["quality"] = quality
    if changes is not None:
        preview["changes"] = changes
    if operations is not None:
        if changes is not None:
            raise StudiosError("Escolha alteracoes ou operacoes para cada prévia.")
        preview["operations"] = operations
    if sound_scene_id is not None:
        preview["soundSceneId"] = sound_scene_id
    if sound_track_roles:
        if not sound_scene_id:
            raise StudiosError("Informe ficha_som_id para mixar faixas da timeline na prévia.")
        preview["soundTrackRoles"] = sound_track_roles
    if sound_choice is not None:
        if not sound_scene_id:
            raise StudiosError("Informe ficha_som_id para escolher as camadas da escuta.")
        preview["soundChoice"] = sound_choice
    return {"expectedRevision": revision, "preview": preview}


@server.tool()
def previa_timeline(document_id: str, revisao: int, quadro_inicial: int, quadro_final: int,
                    alteracoes: list[dict] | None = None, aguardar_segundos: int = 300,
                    chave: str | None = None, operacoes: list[dict] | None = None,
                    ficha_som_id: str | None = None, faixas_timeline: dict[str, str] | None = None,
                    escolha_som: dict | None = None, qualidade: Literal["draft", "detail"] = "draft") -> dict:
    """Renderiza só a janela indicada sem editar a revisão salva. Use o assetId em ver_quadro ou baixar_arquivo.

    Informe a janela no relógio da timeline, com quadro_final exclusivo. As alterações têm o mesmo contrato
    de editar_timeline. ficha_som_id projeta o som sobre o corte da própria prévia. Para ler um quadro
    absoluto da prévia, converta (quadro - quadro_inicial) / frameRate, conforme o resultado.
    qualidade=detail confere acabamento em resolução de saída.
    A revisão e a chave identificam o pedido. Defina aguardar_segundos=0 para retornar o job imediatamente.
    """
    body = preview_body(revisao, quadro_inicial, quadro_final, alteracoes, operacoes,
                        ficha_som_id, faixas_timeline, escolha_som, qualidade)
    key = operation_key(chave)
    return timeline_job_result(start_timeline_job(document_id, body, key), key, aguardar_segundos)


@server.tool()
def comparar_timeline(document_id: str, revisao: int, quadro_inicial: int, quadro_final: int,
                      alteracoes_b: list[dict] | None = None, alteracoes_a: list[dict] | None = None,
                      aguardar_segundos: int = 300, chave: str | None = None,
                      operacoes_b: list[dict] | None = None, operacoes_a: list[dict] | None = None,
                      ficha_som_id: str | None = None, faixas_timeline: dict[str, str] | None = None,
                      escolha_som_a: dict | None = None, escolha_som_b: dict | None = None,
                      qualidade: Literal["draft", "detail"] = "draft") -> dict:
    """Compara A e B na mesma revisão e janela. Envie alteracoes_b ou operacoes_b para montar a alternativa B.

    Sem alteração ou operação em A, A é o corte salvo. ficha_som_id projeta a mesma ficha separadamente em A e B.
    Para comparar uma revisão de composição, use alteracoes_b com changes={compositionRevisionId: "..."}.
    qualidade=detail mantém resolução integral dos dois lados.
    A comparação aparece pelo comparisonId no Estúdio. Use os assetIds para inspecionar os mesmos quadros.
    Use escolha_som_a e escolha_som_b para testar só o áudio. Informe {roles: ["voice"]} para ouvir a voz
    isolada entre as faixas dirigidas. Para comparar tomadas da mesma frase, informe
    {voiceTake: {lineIndex, layerIndex, assetId}} em cada lado. As tomadas precisam de medição de volume.
    Registre a escolha de áudio na ficha_de_som e mixe o corte escolhido. previa_escolhida aplica a montagem.
    Para aplicar uma escolha,
    passe o jobId vencedor a editar_timeline como previa_escolhida. Nenhuma alternativa é salva automaticamente.
    """
    if alteracoes_b is None and operacoes_b is None and escolha_som_a == escolha_som_b:
        raise StudiosError("Informe alteracoes_b, operacoes_b ou duas escolhas de som distintas.")
    key = operation_key(chave)
    comparison_id = str(uuid.uuid5(uuid.NAMESPACE_URL, f"clicko-timeline:{document_id}:{key}"))
    alternatives = {
        "A": preview_body(revisao, quadro_inicial, quadro_final, alteracoes_a, operacoes_a,
                          ficha_som_id, faixas_timeline, escolha_som_a, qualidade),
        "B": preview_body(revisao, quadro_inicial, quadro_final, alteracoes_b, operacoes_b,
                          ficha_som_id, faixas_timeline, escolha_som_b, qualidade),
    }
    results = {}
    jobs = {}
    deadline = time.monotonic() + aguardar_segundos
    for label, body in alternatives.items():
        body["preview"].update(comparisonId=comparison_id, side=label)
        child_key = "mcp-ab-" + hashlib.sha256(f"{key}:{label}".encode()).hexdigest()
        try:
            jobs[label] = (start_timeline_job(document_id, body, child_key), child_key)
        except StudiosError as error:
            results[label] = {"status": "submission_error", "error": {"message": str(error)},
                              "requestKey": child_key}
    for label, (job, child_key) in jobs.items():
        results[label] = timeline_job_result(job, child_key, deadline - time.monotonic())
    length = quadro_final - quadro_inicial
    inspection = sorted({0, length // 2, length - 1})
    return {"expectedRevision": revisao, "window": {"startFrame": quadro_inicial, "endFrame": quadro_final},
            "requestKey": key, "comparisonId": comparison_id, "alternatives": results,
            "changes": {"A": alteracoes_a or [], "B": alteracoes_b},
            "operations": {"A": operacoes_a or [], "B": operacoes_b or []},
            "inspectionFrames": [{"timelineFrame": quadro_inicial + frame, "previewFrame": frame}
                                 for frame in inspection]}


@server.tool()
def consultar_comparacoes_timeline(document_id: str, comparacao_id: str | None = None) -> dict:
    """Lista as comparações de um projeto ou carrega um par com trabalhos, resultados e avisos."""
    path = timeline_path(document_id) + "/comparisons"
    return call("GET", f"{path}/{quote(comparacao_id, safe='')}" if comparacao_id else path)


@server.tool()
def exportar_timeline(document_id: str, revisao: int, aguardar_segundos: int = 900,
                       chave: str | None = None) -> dict:
    """Exporta a revisão escolhida. Use baixar_arquivo com o assetId da entrega concluída."""
    key = operation_key(chave)
    job = start_timeline_job(document_id, {"expectedRevision": revisao}, key)
    return timeline_job_result(job, key, aguardar_segundos)


@server.tool()
def baixar_timeline_editavel(document_id: str, job_id: str, destino: str,
                             editor: Literal["resolve"] | None = None) -> dict:
    """Baixa o ZIP de uma exportação concluída. editor=resolve inclui MOV com alfa para o DaVinci."""
    return download_exchange_zip(timeline_path(document_id) + f"/exports/{quote(job_id, safe='')}/interchange",
                                 destino, "sequencia-clicko.zip", {"editor": editor} if editor else None)


def download_exchange_zip(path, destino, filename, params=None):
    assert_loopback(ORIGIN)
    target = Path(destino).expanduser().resolve()
    if target.is_dir():
        target = target / filename
    temporary = None
    try:
        with httpx.stream("GET", API + path, headers={"Authorization": "Bearer " + bridge_token()}, params=params,
                          timeout=600, follow_redirects=False) as response:
            response.raise_for_status()
            target.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as output:
                temporary = Path(output.name)
                for chunk in response.iter_bytes():
                    output.write(chunk)
            temporary.replace(target)
    except (httpx.HTTPError, OSError) as error:
        raise StudiosError(f"Não foi possível baixar o pacote de intercâmbio ({error}).") from error
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
    return {"path": str(target), "bytes": target.stat().st_size, "mediaType": "application/zip"}


def scene_exchange_path(document_id, cena_id):
    return f"/studios/v1/video/documents/{quote(document_id, safe='')}/direction/scene-cards/{quote(cena_id, safe='')}/exchange"


@server.tool()
def preparar_intercambio_cena(document_id: str, cena_id: str, revisao: int, destino: str | None = None,
                              fontes: list[str] | None = None) -> dict:
    """Retorna ficha, relógio, intervalo e clipes da cena. Com destino, guarda ZIP com as mídias."""
    path = scene_exchange_path(document_id, cena_id) + "/brief"
    params = [("revision", str(revisao)), *(("source_asset_id", item) for item in fontes or [])]
    if destino:
        return download_exchange_zip(path, destino, "cena-clicko.zip", [*params, ("package", "true")])
    return call("GET", path, params=params)


@server.tool()
def registrar_retorno_cena(document_id: str, cena_id: str, manifesto: dict, arquivos: list[str],
                          projeto_fonte: str | None = None, chave: str | None = None) -> dict:
    """Registra um retorno sem alterar a timeline. Envie um arquivo por alvo, na ordem de targets.

    manifesto tem expectedRevision, tool, label, targets [{trackId, itemId, sourceStartFrame, alpha}],
    toolVersion, decision e sourceAssetIds. Imagem volta sem som ou como ZIP de PNGs numerados.
    Cada retorno de áudio é WAV 48 kHz.
    Para Blender, Cavalry ou Resolve, inclua o arquivo de projeto. Use operations em comparar_timeline
    para revisar e use o job vencedor em editar_timeline quando decidir aplicar.
    """
    with ExitStack() as stack:
        files = [("media", scene_exchange_file(stack, filename)) for filename in arquivos]
        if projeto_fonte:
            files.append(("source", scene_exchange_file(stack, projeto_fonte)))
        return call("POST", scene_exchange_path(document_id, cena_id), files=files,
                    data={"manifest": json.dumps(manifesto, ensure_ascii=False)}, request_key=operation_key(chave), timeout=600)


def scene_exchange_file(stack, filename):
    path = Path(filename).expanduser().resolve()
    if not path.is_file() or path.stat().st_size > 512 * 1024**2:
        raise StudiosError("Informe um arquivo local de até 512 MB para o intercâmbio.")
    return (path.name, stack.enter_context(path.open("rb")), "application/octet-stream")


@server.tool()
def consultar_intercambio_cena(document_id: str, cena_id: str, antes: str | None = None) -> dict:
    """Consulta o histórico por cena, com operações de montagem, arquivos e aviso de revisão alterada."""
    return call("GET", scene_exchange_path(document_id, cena_id), params={"before": antes} if antes else None)


@server.tool()
def renderizar_blender_cena(document_id: str, cena_id: str, revisao: int, intercambio_fonte_id: str,
                           titulo: str, alvo: dict, quadros: int, primeiro_quadro_blender: int = 1,
                           decisao: str = "", amostras: int = 12, chave: str | None = None,
                           aguardar_segundos: int = 0) -> dict:
    """Renderiza um .blend registrado na cena e devolve operações para revisar o retorno pelo MCP.

    Use registrar_retorno_cena com tool=blender, targets=[] e arquivos=[] para guardar um .blend
    antes do primeiro render. O alvo segue o contrato de targets. Nenhum corte é aplicado.
    """
    body = {"expectedRevision": revisao, "previousExchangeId": intercambio_fonte_id,
            "label": titulo, "decision": decisao, "target": alvo, "blenderStartFrame": primeiro_quadro_blender,
            "renderFrames": quadros, "samples": amostras}
    key = operation_key(chave)
    job = call("POST", scene_exchange_path(document_id, cena_id) + "/blender", json_body=body, request_key=key)
    return timeline_job_result(job, key, aguardar_segundos)


@server.tool()
def consultar_trabalho(job_id: str) -> dict:
    """Consulta situação, progresso e arquivo de um trabalho de exportação ou prévia."""
    return job_result(call("GET", f"/studios/v1/jobs/{job_id}"))


@server.tool()
def cancelar_trabalho(job_id: str, motivo: str | None = None) -> dict:
    """Cancela um trabalho de exportação ou prévia. O último corte salvo continua disponível."""
    body = {"reason": motivo} if motivo is not None else {}
    return job_result(call("POST", f"/studios/v1/jobs/{job_id}/cancel", json_body=body))


@server.tool()
def relatorio_edicao(document_id: str, revisao: int | None = None) -> dict:
    """Consulta revisões, tempos de fila e processamento, resultados técnicos e avaliação editorial."""
    path = f"/studios/v1/video/documents/{document_id}/timeline/report"
    return call("GET", path, params={"revision": revisao}) if revisao is not None else call("GET", path)


@server.tool()
def registrar_avaliacao_edicao(document_id: str, revisao: int, quadro_inicial: int, quadro_final: int,
                                avaliador: str, tema: str, mudanca: str, prova: str,
                                compreendeu: bool | None = None, reconheceu_prova: bool | None = None,
                                notas_voz: str | None = None, notas_som: str | None = None,
                                render_job_id: str | None = None, chave: str | None = None,
                                medicoes_sincronia: list[dict] | None = None,
                                primeira_exibicao: dict | None = None) -> dict:
    """Registra respostas da primeira exibição por revisão e intervalo. Use um apelido para o avaliador.

    Registre as respostas que a pessoa deu sobre o tema, o que mudou e o que comprova a mudança.
    As opções compreendeu e reconheceu_prova avaliam essas respostas. Deixe-as omitidas se não avaliadas.
    Para uma medição feita na prévia, informe {markerId, layer, expectedFrame, observedFrame} em
    medicoes_sincronia. Use image, text ou audio para layer e conte os quadros no relógio da timeline.
    Para a descoberta, informe {cardId, source, audienceFamiliarity, expectation, discoveryFrame, emphasisHeard}
    em primeira_exibicao. Use viewer para relato de espectador ou editor_audit para sua própria análise.
    """
    body = {"revision": revisao, "startFrame": quadro_inicial, "endFrame": quadro_final,
            "reviewer": avaliador, "topic": tema, "change": mudanca, "proof": prova}
    optional = {"understood": compreendeu, "recognizedProof": reconheceu_prova,
                "voiceNotes": notas_voz, "soundNotes": notas_som, "renderJobId": render_job_id,
                "syncMeasurements": medicoes_sincronia, "firstViewing": primeira_exibicao}
    key = operation_key(chave)
    receipt = call("POST", f"/studios/v1/video/documents/{document_id}/timeline/report", request_key=key,
                   json_body={**body, **{name: value for name, value in optional.items() if value is not None}})
    return {**receipt, "requestKey": key}


@server.tool()
def enviar_material(document_id: str, caminho: str, titulo: str | None = None) -> dict:
    """Envia vídeo, áudio ou imagem do computador e vincula ao projeto. Informe o caminho absoluto."""
    path = Path(caminho).expanduser().resolve()
    if not path.is_file():
        raise StudiosError(f"Arquivo não encontrado: {path}")
    if path.stat().st_size > MAX_UPLOAD_BYTES:
        raise StudiosError("O arquivo passa de 1 GB.")
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    route = f"/studios/v1/video/documents/{document_id}/assembly-materials"
    data = {"title": titulo or path.name}
    if mime.startswith("image/"):
        route = "/assets/upload"
        data.update(workspace_id=document(document_id)["workspaceId"], tags="studio,source")
    with path.open("rb") as handle:
        item = call("POST", route, data=data, files={"file": (path.name, handle, mime)}, timeout=600)
    doc = document(document_id)
    if not any(asset["id"] == item["id"] for asset in doc.get("assets") or []):
        doc["assets"].append({"id": item["id"], "mediaType": item.get("mediaType") or mime,
                              "checksum": item["checksumSha256"], "origin": "workspace",
                              "rightsStatus": "unknown", "provenance": {}})
        doc = call("PUT", f"/studios/v1/documents/{document_id}",
                   json_body={"expectedRevision": doc["revision"], "document": doc})
    probe = None
    if (item.get("mediaType") or mime).startswith("video/"):
        try:
            probe = call("GET", f"/studios/v1/video/assets/{item['id']}/probe",
                         params={"workspace_id": doc["workspaceId"]})
        except StudiosError:
            probe = None
    return {"assetId": item["id"], "mediaType": item.get("mediaType") or mime, "revision": doc["revision"], "probe": probe}


@server.tool()
def ver_quadro(asset_id: str, segundo: float = 0.0, largura: int = 640) -> Image:
    """Extrai um quadro de um vídeo do projeto no tempo indicado (segundos) para você ver a imagem."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise StudiosError("FFmpeg não encontrado no PATH.")
    response = call("GET", f"/assets/{asset_id}/content", raw=True, timeout=600)
    with tempfile.TemporaryDirectory() as directory:
        source, frame = Path(directory) / "source", Path(directory) / "frame.jpg"
        source.write_bytes(response.content)
        subprocess.run([ffmpeg, "-v", "error", "-ss", f"{max(0.0, segundo):.3f}", "-i", str(source), "-frames:v", "1",
                        "-vf", f"scale={max(160, min(largura, 1920))}:-2", "-q:v", "3", str(frame)],
                       check=True, capture_output=True, timeout=60)
        return Image(data=frame.read_bytes(), format="jpeg")


@server.tool()
def analisar_material(document_id: str, asset_id: str, aguardar_segundos: int = 600) -> dict:
    """Detecta cenas e transcreve a fala de um material (decupagem). Retorna o relatório quando terminar."""
    doc = document(document_id)
    row = call("POST", f"/studios/v1/video/documents/{document_id}/direction", idempotent=True,
               json_body={"expectedRevision": doc["revision"], "operation": "analyze", "analysisAssetId": asset_id})
    row = wait_revision(document_id, row["id"], aguardar_segundos)
    if row["status"] == "succeeded":
        row["analysis"] = call("GET", f"/studios/v1/video/documents/{document_id}/direction/{row['id']}/analysis")
    return row


@server.tool()
def executar_direcao(document_id: str, pedido: dict, aguardar_segundos: int = 300,
                     revisao: int | None = None, chave: str | None = None) -> dict:
    """Executa uma operação da Direção audiovisual e espera o resultado.

    `pedido` segue DirectionRequest (camelCase). Passe revisao para fixar a base, e reutilize chave ao repetir o pedido.
    Operações: "timing" (assembly + cues), "preview" (assembly + cutIndex, beforeFrames, afterFrames),
    "mix" (assembly + layers [{assetId, role: voice|music|effects|ambience, offsetFrames, gainDb,
    sourceStartFrame, sourceDurationFrames, durationFrames, fadeInFrames, fadeOutFrames, loopCrossfadeFrames,
    panorama, gainPoints: [{frame, gainDb}], useOriginalAudio, treatment}], musicDucking, exportStems e
    stemFormat (wav|flac) opcionais),
    "remaster" (assembly com um clipe completo e audioAssetId, preserva o fluxo original de vídeo.
    commercialAudio exige que as fontes tenham direitos verificados),
    "scene" (program {runtime: node|python, code, width, height, frames, packages, startFrame, totalFrames,
    parameters}). O worker expõe o caminho dos parâmetros JSON em SCENE_PARAMETERS.
    Use o mesmo programa e totalFrames nas janelas consecutivas de até 300 quadros. Calcule o estado pelo tempo
    absoluto SCENE_START_FRAME + quadro local, salve as imagens com a numeração local e use o assetId na timeline.
    A operação exige Owner/Admin e Docker. Confira as capacidades em status.
    "template" (template = dados da cartela de marca), "decision" (escolha de mixagem com priorRevisionId,
    selectedAssetId e direction). A operação "claude" (API paga) não está disponível aqui.
    """
    if pedido.get("operation") == "claude":
        raise StudiosError("A operação claude usa a API paga; aqui você mesmo dirige pelas outras operações.")
    revision = revisao if revisao is not None else document(document_id)["revision"]
    row = call("POST", f"/studios/v1/video/documents/{document_id}/direction", idempotent=True,
               request_key=chave, json_body={**pedido, "expectedRevision": revision})
    return wait_revision(document_id, row["id"], aguardar_segundos) if row["status"] in {"queued", "running"} else row


def composition_path(document_id, cena_id):
    return f"/studios/v1/video/documents/{document_id}/direction/compositions/{quote(cena_id, safe='')}"


@server.tool()
def consultar_composicao_cena(document_id: str, cena_id: str, composicao_revisao_id: str | None = None) -> dict:
    """Lê as camadas e a câmera da cena atual ou de uma revisão fixada."""
    return call("GET", composition_path(document_id, cena_id),
                params={"revision_id": composicao_revisao_id} if composicao_revisao_id else None)


@server.tool()
def preparar_superficie_chroma(
    document_id: str, revisao: int, asset_id: str, quadros: int, quadro_inicial: int = 0,
    cor: Literal["green", "blue"] = "green", area: tuple[float, float, float, float] | None = None,
    margem: float = .14, expandir_borda: int = 1, chave: str | None = None,
) -> dict:
    """Extrai os cantos de uma superfície verde/azul e salva seu matte em 30 fps.

    O quadro_inicial usa o relógio da fonte a 30 fps e quadros aceita de 2 a 180.
    area=(x,y,largura,altura) restringe a busca no enquadramento do projeto.
    Use surfaceKeys no grupo e matteAssetId em uma pista de máscara luma sobre a composição.
    O matte e a composição começam no quadro 0 local. Alinhe a entrada deles ao primeiro
    quadro analisado da tomada. margem amplia a projeção e expandir_borda trata o filete
    de chroma. Confira dedos e bordas no A/B. A ferramenta não muda a timeline.
    """
    body = {
        "expectedRevision": revisao, "sourceAssetId": asset_id, "startFrame": quadro_inicial,
        "durationFrames": quadros, "keyColor": cor, "padding": margem, "edgeExpand": expandir_borda,
    }
    if area is not None:
        body["searchArea"] = area
    return call("POST", f"/studios/v1/video/documents/{document_id}/direction/surfaces/chroma",
                json_body=body, request_key=operation_key(chave), timeout=120)


@server.tool()
def editar_composicao_cena(document_id: str, cena_id: str, revisao: int,
                          composicao: dict | None = None, alteracoes: list[dict] | None = None,
                          base_composicao_revisao_id: str | None = None, chave: str | None = None) -> dict:
    """Cria uma composição ou ajusta camadas sobre uma revisão explícita.

    Use durationFrames, background, camera e layers. A posição de cada camada é o seu centro, em 540 × 960.
    Os tipos são image, rect, ellipse, ring, text e light. Defina id, label, kind, width e height,
    x/y, depth, scale, rotation, opacity, startFrame e endFrame conforme a cena. A câmera usa x/y e zoom.
    Grupos usam parentId com posições de filhos relativas ao centro. Use maskLayerId e maskOnly
    para matte de outra camada. Caminhos usam path como pares normalizados e pathProgress.
    Chave opcional bezier=[x1,y1,x2,y2] controla aceleração entre quadros.
    Para fixar arte em uma superfície filmada, coloque surfaceKeys em um grupo raiz.
    Cada chave tem frame e corners na ordem superior esquerdo, superior direito, inferior
    direito e inferior esquerdo, com coordenadas normalizadas da imagem de saída.
    Use os filhos para a interface e uma pista de matte de luminância sincronizada para oclusão.
    Para inserir a cena na timeline, use compositionRevisionId no clipe em vez de assetId.
    Anime propriedades com keyframes {property, frame, value, easing}. Para alterar, envie
    [{target: "camera" ou id da camada, values: {...}}]. A ordem de layers é a ordem de desenho.
    """
    body = {"expectedRevision": revisao, "composition": composicao, "changes": alteracoes,
            "baseCompositionRevisionId": base_composicao_revisao_id}
    return call("PUT", composition_path(document_id, cena_id), request_key=operation_key(chave),
                json_body={key: value for key, value in body.items() if value is not None})


@server.tool()
def renderizar_janela_cena(document_id: str, cena_id: str, revisao: int, composicao_revisao_id: str,
                           quadro_inicial: int, quadro_final: int, ocultar_camadas: list[str] | None = None,
                           aguardar_segundos: int = 300, chave: str | None = None) -> dict:
    """Renderiza até 300 quadros de uma revisão da cena. O fim é exclusivo.

    Use o assetId na timeline e os quadros de inspeção para rever o gesto. Omitir camadas por ID
    permite uma prova limpa para avaliar leitura e movimento. O corte ativo permanece disponível.
    """
    row = call("POST", composition_path(document_id, cena_id) + "/render", request_key=operation_key(chave),
               json_body={"expectedRevision": revisao, "compositionRevisionId": composicao_revisao_id,
                          "startFrame": quadro_inicial, "endFrame": quadro_final, "hiddenLayers": ocultar_camadas or []})
    return wait_revision(document_id, row["id"], aguardar_segundos) if aguardar_segundos and row["status"] in {
        "queued", "running",
    } else row


@server.tool()
def repertorio_de_som(document_id: str, consulta: str = "", ficha_id: str | None = None) -> dict:
    """Busca guias de direção sonora por intenção ou abre uma ficha completa com fonte."""
    params = {"query": consulta, **({"guide_id": ficha_id} if ficha_id else {})}
    return call("GET", f"/studios/v1/video/documents/{document_id}/direction/sound-repertoire", params=params)


@server.tool()
def buscar_audio(document_id: str, consulta: str = "", fonte: Literal["projeto", "commons", "automatica"] = "projeto",
                 funcao: Literal["voice", "music", "effects", "ambience"] | None = None,
                 duracao_minima_ms: int | None = None, sem_voz: bool = False) -> dict:
    """Busca sons locais ou referências do Commons. Em automática, consulte o Commons se o acervo útil estiver vazio."""
    base = f"/studios/v1/video/documents/{document_id}/direction"
    if fonte == "commons":
        return call("POST", f"{base}/scene-reference-search", json_body={"gap": consulta, "media": "audio"})
    params = {"query": consulta, "without_voice": sem_voz}
    if funcao:
        params["role"] = funcao
    if duracao_minima_ms is not None:
        params["min_duration_ms"] = duracao_minima_ms
    found = call("GET", f"{base}/sound-materials", params=params)
    if fonte != "automatica" or not consulta.strip() or any(
        item["rightsStatus"] == "verified" for item in found["items"]
    ):
        return found
    external = call("POST", f"{base}/scene-reference-search", json_body={"gap": consulta, "media": "audio"})
    return {**found, "externalReferences": external["items"]}


@server.tool()
def vincular_audio(document_id: str, asset_id: str) -> dict:
    """Vincula uma faixa autorizada do acervo do workspace ao projeto."""
    doc = document(document_id)
    saved = call("PUT", f"/studios/v1/video/documents/{document_id}/direction/sound-materials/{asset_id}",
                 json_body={"expectedRevision": doc["revision"]})
    return {"assetId": asset_id, "revision": saved["revision"]}


@server.tool()
def importar_referencia_da_cena(document_id: str, cena_id: str, referencia_id: str) -> dict:
    """Importa o arquivo original de uma referência do Commons já autorizada na ficha de cena."""
    doc = document(document_id)
    route = f"/studios/v1/video/documents/{document_id}/direction/scene-cards/{cena_id}/references/{referencia_id}/import"
    result = call("POST", route, json_body={"expectedRevision": doc["revision"]})
    return {"assetId": result["asset"]["id"], "revision": result["document"]["revision"], "reused": result["reused"]}


@server.tool()
def cotar_efeito_sonoro(document_id: str, duracao_segundos: float) -> dict:
    """Consulta o limite de custo para síntese de efeito. A cotação é local e gratuita."""
    return call("GET", f"/studios/v1/video/documents/{document_id}/direction/sound-generation/quote",
                params={"duration_seconds": duracao_segundos})


@server.tool()
def buscar_musica_licenciavel(document_id: str, consulta: str, instrumental: bool = True) -> dict:
    """Consulta o catálogo profissional do Jamendo e devolve prévias e dados para verificar a licença."""
    return call("GET", f"/studios/v1/video/documents/{document_id}/direction/licensed-music",
                params={"query": consulta, "instrumental": instrumental})


@server.tool()
def registrar_musica_licenciada(document_id: str, caminho: str, titulo: str, origem: str,
                                comprovante_de_uso: str, validade: str | None = None) -> dict:
    """Importa o arquivo licenciado e registra o comprovante e seu escopo neste projeto."""
    source = Path(caminho).expanduser().resolve()
    if not source.is_file() or source.stat().st_size > 100 * 1024 * 1024:
        raise StudiosError("Informe um arquivo de áudio local de até 100 MB.")
    if not comprovante_de_uso.strip() or urlsplit(origem).scheme != "https":
        raise StudiosError("Informe a origem HTTPS e a evidência de autorização para este projeto.")
    doc = document(document_id)
    metadata = {"kind": "music", "sourceUrl": origem, "usageEvidence": comprovante_de_uso,
                "licensedDocumentId": document_id, "licenseExpiresOn": validade}
    with source.open("rb") as audio:
        result = call("POST", "/studios/v1/editing/resources/upload", data={
            "workspace_id": doc["workspaceId"], "title": titulo, "metadata": json.dumps(metadata, ensure_ascii=False),
        }, files={"file": (source.name, audio, mimetypes.guess_type(source.name)[0] or "application/octet-stream")})
    return vincular_audio(document_id, result["id"])


@server.tool()
def registrar_material_licenciado(
    document_id: str, caminho: str, titulo: str, tipo: Literal["image", "video", "sound_effect", "music"],
    origem: str, comprovante_de_uso: str, funcao_editorial: str = "", validade: str | None = None,
    asset_id: str | None = None,
) -> dict:
    """Anexa ao projeto uma mídia local de acervo com URL, evidência de licença e função no filme.

    Use o assetId devolvido em uma tentativa com vínculo pendente para repetir só o vínculo.
    O arquivo do provedor é recebido localmente. A origem é registrada como referência.
    """
    doc = document(document_id)
    if asset_id is None:
        path = Path(caminho).expanduser().resolve()
        url = urlsplit(origem)
        if (not path.is_file() or path.stat().st_size > 100 * 1024**2
                or not comprovante_de_uso.strip() or url.scheme != "https"
                or not url.hostname or url.username or url.password):
            raise StudiosError("Informe arquivo local de até 100 MB, URL HTTPS e comprovante de uso.")
        metadata = {"kind": tipo, "sourceUrl": origem, "usageEvidence": comprovante_de_uso,
                    "editorialFunction": funcao_editorial, "licensedDocumentId": document_id,
                    "licenseExpiresOn": validade}
        with path.open("rb") as opened:
            item = call("POST", "/studios/v1/editing/resources/upload", data={
                "workspace_id": doc["workspaceId"], "title": titulo,
                "metadata": json.dumps(metadata, ensure_ascii=False),
            }, files={"file": (path.name, opened, mimetypes.guess_type(path.name)[0] or "application/octet-stream")},
                timeout=600)
        asset_id = item["id"]
    try:
        saved = call("POST", f"/studios/v1/documents/{quote(document_id, safe='')}/editing-resources",
                     json_body={"assetId": asset_id, "expectedDocumentRevision": doc["revision"]})
    except StudiosError as error:
        return {"assetId": asset_id, "status": "attachment_pending", "message": str(error)}
    return {"assetId": asset_id, "revision": saved["revision"], "status": "attached"}


@server.tool()
def cotar_musica(document_id: str, duracao_segundos: float) -> dict:
    """Calcula o limite de custo para composição instrumental, sem chamar o fornecedor."""
    return call("GET", f"/studios/v1/video/documents/{document_id}/direction/sound-generation/quote",
                params={"duration_seconds": duracao_segundos, "kind": "music"})


@server.tool()
def compor_musica(document_id: str, prompt: str, duracao_segundos: float, teto_microusd: int,
                 chave_da_tentativa: str) -> dict:
    """Solicita música instrumental quando há fornecedor configurado e orçamento autorizado."""
    return call("POST", f"/studios/v1/video/documents/{document_id}/direction/sound-generation",
                request_key=chave_da_tentativa, timeout=150,
                json_body={"kind": "music", "prompt": prompt, "durationSeconds": duracao_segundos,
                           "maxCostMicrousd": teto_microusd})


@server.tool()
def gerar_efeito_sonoro(document_id: str, prompt: str, duracao_segundos: float,
                        teto_microusd: int, chave_da_tentativa: str, repetir_em_loop: bool = False) -> dict:
    """Gera um efeito com fornecedor configurado e teto já autorizado. Reuse a chave ao consultar a mesma tentativa."""
    return call("POST", f"/studios/v1/video/documents/{document_id}/direction/sound-generation",
                request_key=chave_da_tentativa, json_body={"prompt": prompt, "durationSeconds": duracao_segundos,
                "maxCostMicrousd": teto_microusd, "loop": repetir_em_loop})


@server.tool()
def inspecionar_audio(document_id: str, asset_id: str, janela: dict | None = None,
                      aguardar_segundos: int = 300) -> dict:
    """Extrai o áudio de um material do projeto e mede nível, pico, canais e silêncio.

    Envie startFrame e endFrame em janela para uma prévia de até 30 segundos.
    O WAV fica no projeto e pode ser baixado ou usado na mixagem.
    """
    return executar_direcao(document_id, {
        "operation": "extract_audio", "audioExcerpt": {"assetId": asset_id, "window": janela},
    }, aguardar_segundos)


@server.tool()
def ficha_de_som(document_id: str, cena_id: str, plano: dict | None = None) -> dict:
    """Consulta ou salva a ficha de som, suas âncoras e as tomadas de voz.

    Para um som que acompanha a timeline, associe a camada a eventAnchor {markerId, offsetFrames, cue}.
    O deslocamento pertence à âncora e pode ser negativo. Para a direção de voz, use voiceLines com texto,
    intention, emphasis, pronunciation, pauseAfterFrames, takeAssetIds e selectedTakeAssetId.
    """
    route = f"/studios/v1/video/documents/{document_id}/direction/scene-cards/{cena_id}/sound"
    if plano is not None:
        doc = document(document_id)
        call("PUT", route, json_body={"expectedRevision": doc["revision"], "plan": plano})
    return call("GET", route)


@server.tool()
def salvar_montagem(document_id: str, montagem: dict) -> dict:
    """Salva o rascunho de montagem usado para calcular as posições das fichas."""
    doc = document(document_id)
    saved = call("PUT", f"/studios/v1/video/documents/{document_id}/direction/assembly-draft",
                 json_body={"expectedRevision": doc["revision"], "assembly": montagem})
    return {"revision": saved["revision"]}


@server.tool()
def salvar_trecho_roteiro(document_id: str, trecho_id: str, titulo: str, texto: str) -> dict:
    """Salva um trecho que pode ser ligado à ficha de cena por id e version."""
    current = document(document_id)
    saved = call("PUT", f"/studios/v1/video/documents/{document_id}/direction/scene-script",
                 json_body={"expectedRevision": current["revision"], "excerpt": {
                     "id": trecho_id, "title": titulo, "text": texto,
                 }})
    excerpts = saved["composition"]["narrative"]["sceneScript"]["items"]
    return {"revision": saved["revision"], "excerpt": next(item for item in excerpts if item["id"] == trecho_id)}


@server.tool()
def salvar_ficha_cena(document_id: str, ficha: dict, anexar_do_acervo: bool = False,
                      checksum_do_candidato: str | None = None) -> dict:
    """Salva a ficha e sua evidência. Use timelineItemIds e proofHoldFrames para ligá-la à timeline.

    directionIntent recebe {expectation, discovery, evidenceToSee, materialToFind, rhythmAndSound,
    viewingQuestion, referenceDecision}. Descreva a ação visível e sua consequência antes de escolher
    o tratamento. Use evidence e observedAction para registrar a observação depois da prévia.
    motionProgression dentro de directionIntent recebe {inheritedState, visibleChange, consequence,
    framingReason}. Use para ligar o gesto ao plano vizinho e justificar escala ou ponto de vista.

    editorialDecision guarda {familiarState, openQuestion, inferenceLimit, proofMarkerId, answerMarkerId,
    textItemId, motif}. Para retomar um motivo use {key, phase, meaning}, com phase setup ou return.
    Para revisar uma virada, adicione pause com {mode, questionMarkerId, resumeMarkerId}. Use comparison
    para uma pergunta que precisa manter a prova disponível e anticipation para uma pausa após a preparação.
    A retomada da cena pode anteceder o marcador de resposta.

    actionRequirement especifica {subject, action, initialState, result} em frases curtas.
    observedAction usa os mesmos campos para anotar o que foi visto dentro de evidence. Deixe estados
    ausentes quando não aparecerem no intervalo. Preencha a observação só depois de consultar o trecho.

    Para vincular a evidência de um candidato autorizado da busca do acervo, envie anexar_do_acervo
    e o checksum do candidato retornado pela busca.

    Para guardar fontes candidatas da decupagem, envie alternatives com {id, evidence, clock, role,
    shows, missing}. Evidence recebe a janela com assetId, checksum, startMs e endMs.

    Para dirigir a arte, use artDirection com {options, selectedOptionId, choiceReason}. Cada opção
    guarda {id, title, approach, action, reaction, pointOfView, brandRole, styleFrames}. Approach aceita
    2d, 3d, capture, generated ou hybrid. Um quadro de estilo usa {phase, description, assetId, checksum,
    atMs}, com phase setup, turn ou payoff. Asset e checksum são opcionais para quadros descritos.
    Anote referenceDecision e originalApplication. Para fixar uma composição, use compositionSource
    com {kind, revisionId}, sendo kind layers ou program. A escolha fica a cargo do diretor.
    """
    doc = document(document_id)
    body = {"expectedRevision": doc["revision"], "card": ficha}
    if anexar_do_acervo:
        body.update(attachFromLibrary=True, candidateChecksum=checksum_do_candidato)
    saved = call("PUT", f"/studios/v1/video/documents/{document_id}/direction/scene-cards",
                 json_body=body)
    return {"revision": saved["revision"], "cardId": ficha["id"]}


@server.tool()
def consultar_producao_cena(document_id: str, cena_id: str) -> dict:
    """Reúne direção de arte, referências de composição, cobertura, montagem, som e primeira exibição da ficha.

    Os estados mostram evidência registrada e itens para revisão. Use os arquivos e a primeira exibição
    para decidir qualidade. O parecer informa revisão, procedência e custo registrado no projeto.
    """
    route = f"/studios/v1/video/documents/{quote(document_id, safe='')}/direction/scene-cards/{quote(cena_id, safe='')}/production"
    return call("GET", route)


@server.tool()
def medir_pausa_sonora(document_id: str, cena_id: str, revisao: int, medicao: dict) -> dict:
    """Mede e registra RMS de uma pausa num arquivo existente, sem mixar ou renderizar mídia.

    Envie {assetId, checksum, sourcePauseStartMs, beforeMs, afterMs}. O início é no relógio do arquivo
    medido. A duração vem da pergunta e retomada da ficha, com a mesma velocidade do arquivo.
    signal informa mix, voice, music, effects ou ambience. minimumDropDb é opcional e definido pelo
    diretor. Compare níveis relativos no próprio arquivo. A medição não substitui a escuta.
    """
    route = (f"/studios/v1/video/documents/{quote(document_id, safe='')}/direction/scene-cards/"
             f"{quote(cena_id, safe='')}/sound/inspect-pause")
    return call("POST", route, json_body={**medicao, "expectedRevision": revisao})


@server.tool()
def consultar_decupagem_cena(document_id: str, cena_id: str) -> dict:
    """Lê as alternativas, os planos ordenados, os intervalos de origem e suas posições no corte.

    Se há uma intenção declarada, a Clicko aponta funções ainda sem material e emendas sem nota.
    Use a revisão devolvida ao editar. A responsabilidade de verificar continuidade visual é do diretor.
    """
    route = f"/studios/v1/video/documents/{quote(document_id, safe='')}/direction/scene-cards/{quote(cena_id, safe='')}/shots"
    return call("GET", route)


@server.tool()
def salvar_decupagem_cena(document_id: str, cena_id: str, revisao: int, decupagem: dict) -> dict:
    """Salva a ordem dos planos de uma ficha sobre a revisão lida em consultar_decupagem_cena.

    Envie shots com {id, alternativeId, role, startMs, endMs, expectedEvidence, expectedClock}.
    Use a janela e o relógio da alternativa em expectedEvidence e expectedClock. O próprio plano
    pode selecionar uma janela menor, uma readingWindow e um timelineItemId para fixar a ocorrência.
    Descreva o que continua do plano anterior em continuityNote. Se desejar, declare intent com
    {mode, anchor, requiredRoles}. Mode aceita continuous_action, process ou motif. Uma lista
    vazia de shots remove os planos. A edição grava as escolhas da ficha sem montar a timeline.
    """
    route = f"/studios/v1/video/documents/{quote(document_id, safe='')}/direction/scene-cards/{quote(cena_id, safe='')}/shots"
    saved = call("PUT", route, json_body={**decupagem, "expectedRevision": revisao})
    return {"revision": saved["revision"], "cardId": cena_id}


@server.tool()
def buscar_materiais_de_cena(document_id: str, consulta: str = "", funcao: EditorialRole | None = None,
                             escopo: Literal["project", "workspace"] = "project", cena_id: str | None = None) -> dict:
    """Busca materiais por função ou pela ação exigida numa ficha indicada em cena_id.

    actionFit descreve a correspondência lexical entre a exigência e as anotações de um intervalo.
    Consulte o trecho e o status de acesso antes de escolher. missing_evidence indica que nenhuma
    anotação candidata cobre todos os campos; itens parciais ou de catálogo ainda podem dar contexto.
    """
    params = {"q": consulta, "scope": escopo}
    if funcao is not None:
        params["role"] = funcao
    if cena_id is not None:
        params["card_id"] = cena_id
    return call("GET", f"/studios/v1/video/documents/{document_id}/direction/scene-materials", params=params)


@server.tool()
def mixar_ficha_de_som(document_id: str, cena_id: str, janela: dict | None = None, faixas: bool = False,
                       aguardar_segundos: int = 300, revisao: int | None = None,
                       chave: str | None = None, recuo_musical: dict | None = None,
                       audio_comercial: bool = False,
                       faixas_timeline: dict[str, Literal["voice", "music", "effects", "ambience"]] | None = None) -> dict:
    """Mixa a ficha na timeline ou no rascunho de clipes. Para uma prévia WAV, informe startFrame e endFrame.

    Use revisao para fixar a base. recuo_musical aceita thresholdDb, ratio, attackMs, releaseMs e roles.
    Use audio_comercial para exigir direitos verificados das fontes. faixas_timeline associa os IDs
    das faixas de áudio nativas a voice, music, effects ou ambience para incluí-las na mixagem.
    """
    revision = revisao if revisao is not None else document(document_id)["revision"]
    route = f"/studios/v1/video/documents/{document_id}/direction/scene-cards/{cena_id}/sound/render"
    body = {
        "expectedRevision": revision, "window": janela, "exportStems": faixas,
        "musicDucking": recuo_musical, "commercialAudio": audio_comercial,
    }
    if faixas_timeline is not None:
        body["timelineAudioRoles"] = faixas_timeline
    row = call("POST", route, idempotent=True, request_key=chave, json_body=body)
    return wait_revision(document_id, row["id"], aguardar_segundos) if row["status"] in {"queued", "running"} else row


@server.tool()
def restaurar_ficha_de_som(document_id: str, cena_id: str, revisao_id: str) -> dict:
    """Restaura o plano usado em uma mixagem ou prévia anterior da mesma ficha."""
    doc = document(document_id)
    route = f"/studios/v1/video/documents/{document_id}/direction/scene-cards/{cena_id}/sound/restore/{revisao_id}"
    call("PUT", route, json_body={"expectedRevision": doc["revision"]})
    return ficha_de_som(document_id, cena_id)


@server.tool()
def historico_direcao(document_id: str) -> dict:
    """Histórico da direção do projeto: revisões, resultados, arquivos gerados e disponibilidade de cena/cartela."""
    return call("GET", f"/studios/v1/video/documents/{document_id}/direction")


@server.tool()
def montar_video(document_id: str, montagem: dict, aguardar_segundos: int = 900) -> dict:
    """Monta o MP4 final com o FFmpeg da Clicko e espera o arquivo.

    `montagem` (VideoAssembly, camelCase): aspect "9:16"|"16:9"|"1:1"; clips [{assetId, startFrame,
    durationFrames, fit: contain|cover, transition: {kind: dissolve|dip_to_black, durationFrames 2-90}}]
    (a primeira não tem transição); audioAssetId opcional; loudnessProfile social|youtube|broadcast (exige
    áudio); captions [{startFrame, endFrame, text}] no tempo final; captionPosition lower|upper.
    Use commercialAudio para exigir direitos verificados na entrega comercial.
    Tempos em quadros a 30 fps. Retorna o job e o assetId do MP4 para baixar_arquivo.
    """
    doc = document(document_id)
    job = call("POST", f"/studios/v1/video/documents/{document_id}/assemblies", idempotent=True,
               json_body={"expectedRevision": doc["revision"], "assembly": montagem})
    return job_result(wait_job(job["id"], aguardar_segundos))


@server.tool()
def baixar_arquivo(asset_id: str, destino: str) -> dict:
    """Salva um arquivo do projeto (por exemplo o MP4 montado) no caminho absoluto indicado."""
    target = Path(destino).expanduser().resolve()
    if target.is_dir():
        target = target / f"{asset_id}.mp4"
    target.parent.mkdir(parents=True, exist_ok=True)
    response = call("GET", f"/assets/{asset_id}/content", raw=True, timeout=600)
    target.write_bytes(response.content)
    return {"path": str(target), "bytes": target.stat().st_size, "mediaType": response.headers.get("content-type")}


if __name__ == "__main__":
    assert_loopback(ORIGIN)
    server.run("stdio")
