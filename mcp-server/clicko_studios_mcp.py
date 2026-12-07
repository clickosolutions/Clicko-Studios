"""Clicko Studios MCP server: edit and export videos from an MCP client, with no paid model API.

The MCP client (Claude Code, Claude Desktop) does the editorial reasoning. This server
exposes the local Studios API: projects, materials, frames, analysis, direction
operations (timing, splice preview, mix, programmatic scene, brand card) and the
FFmpeg assembly that delivers the MP4. The paid `claude` direction operation is not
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

import json
import mimetypes
import os
import shutil
import subprocess
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlsplit

import httpx
import jwt
from mcp.server import MCPServer
from mcp.server.mcpserver import Image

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


class StudiosError(RuntimeError):
    pass


def call(method: str, path: str, *, json_body: Any = None, files: Any = None, data: Any = None,
         params: Any = None, idempotent: bool = False, request_key: str | None = None,
         raw: bool = False, timeout: float = 120) -> Any:
    assert_loopback(ORIGIN)
    headers = {"Authorization": "Bearer " + bridge_token()}
    if request_key or idempotent:
        headers["Idempotency-Key"] = request_key or "mcp-" + uuid.uuid4().hex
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
        if job["status"] in {"succeeded", "failed", "cancelled", "dead_letter"} or time.monotonic() > deadline:
            return job
        time.sleep(1.5)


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
        "Edite vídeos no Estúdio de Vídeo da Clicko sem API paga: você é o diretor. "
        "Fluxo: status → criar_projeto (ou listar_projetos) → enviar_material → ver_quadro / analisar_material "
        "→ montar_video (clipes em quadros a 30 fps, cortes, transições, legendas, trilha) → baixar_arquivo. "
        "Use executar_direcao para prévia de emenda, mixagem, cena programática e cartela de marca. "
        "Os tempos são quadros a 30 fps (1 s = 30 quadros), no tempo de origem de cada material."
    ),
)


@server.tool()
def status() -> dict:
    """Estado da API local dos Studios e dos recursos de montagem, cena, cartela e análise."""
    session = call("GET", "/studios/v1/bridge/session")
    assembly = call("GET", "/studios/v1/video/assembly-capability")
    return {"origin": ORIGIN, "workspace": session.get("workspace"), "user": session.get("user"),
            "assembly": assembly, "identity": IDENTITY}


@server.tool()
def listar_projetos() -> list[dict]:
    """Lista os projetos de vídeo do ambiente (ID, título, revisão e quantidade de materiais)."""
    workspace = call("GET", "/studios/v1/bridge/session")["workspace"]["id"]
    rows = call("GET", "/studios/v1/documents", params={"workspace_id": workspace})
    return [{"documentId": row["documentId"], "title": row["title"], "revision": row["revision"],
             "assemblyProject": (row["composition"].get("narrative") or {}).get("assemblyEngine") == "moneyprinterturbo",
             "assets": len(row.get("assets") or [])}
            for row in rows if row.get("contentType") == "video"]


@server.tool()
def criar_projeto(titulo: str, objetivo: str, publico: str, angulo: str,
                  proporcao: Literal["9:16", "16:9", "1:1"] = "9:16") -> dict:
    """Cria um projeto de vídeo para montagem com materiais próprios. Retorna documentId e revisão."""
    workspace = call("GET", "/studios/v1/bridge/session")["workspace"]["id"]
    width, height = {"9:16": (1080, 1920), "16:9": (1920, 1080), "1:1": (1080, 1080)}[proporcao]
    body = {
        "workspaceId": workspace, "title": titulo, "contentType": "video", "brandRevision": 1,
        "brief": {"objective": objetivo, "audience": publico, "angle": angulo, "format": "video"},
        "composition": {
            "pages": [{"id": "page-1", "width": width, "height": height, "safeArea": 48, "background": "#000000",
                       "durationMs": 15000, "layers": []}],
            "narrative": {"assemblyEngine": "moneyprinterturbo"},
            "tracks": [],
            "mediaTimeline": {"schemaVersion": "studio.media-timeline.v1", "frameRate": {"numerator": FPS, "denominator": 1},
                              "durationFrames": 450, "tracks": []},
        },
        "assets": [], "correlationId": "clicko-mcp",
    }
    created = call("POST", "/studios/v1/documents", json_body=body)
    return {"documentId": created["documentId"], "revision": created["revision"], "title": created["title"]}


@server.tool()
def ver_projeto(document_id: str) -> dict:
    """Mostra briefing, revisão e materiais do projeto (assetId, tipo, checksum)."""
    doc = document(document_id)
    return {"documentId": doc["documentId"], "title": doc["title"], "revision": doc["revision"], "brief": doc["brief"],
            "assets": [{"assetId": item["id"], "mediaType": item.get("mediaType"), "checksum": item.get("checksum")}
                       for item in doc.get("assets") or []],
            "assemblyDraft": (doc["composition"].get("narrative") or {}).get("assemblyDraft")}


@server.tool()
def enviar_material(document_id: str, caminho: str, titulo: str | None = None) -> dict:
    """Envia um vídeo ou áudio do computador (caminho absoluto) e o vincula ao projeto. Até 1 GB."""
    path = Path(caminho).expanduser().resolve()
    if not path.is_file():
        raise StudiosError(f"Arquivo não encontrado: {path}")
    if path.stat().st_size > MAX_UPLOAD_BYTES:
        raise StudiosError("O arquivo passa de 1 GB.")
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    with path.open("rb") as handle:
        item = call("POST", f"/studios/v1/video/documents/{document_id}/assembly-materials",
                    data={"title": titulo or path.name}, files={"file": (path.name, handle, mime)}, timeout=600)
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
            probe = call("GET", f"/studios/v1/video/assets/{item['id']}/probe")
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
def executar_direcao(document_id: str, pedido: dict, aguardar_segundos: int = 300) -> dict:
    """Executa uma operação da Direção audiovisual e espera o resultado.

    `pedido` segue o contrato DirectionRequest (camelCase); `expectedRevision` é preenchido sozinho.
    Operações: "timing" (assembly + cues), "preview" (assembly + cutIndex, beforeFrames, afterFrames),
    "mix" (assembly + layers [{assetId, role: voice|music|effects|ambience, offsetFrames, gainDb,
    sourceStartFrame, sourceDurationFrames, durationFrames, fadeInFrames, fadeOutFrames, loopCrossfadeFrames,
    panorama, gainPoints: [{frame, gainDb}], useOriginalAudio, treatment}], musicDucking, exportStems e
    stemFormat (wav|flac) opcionais),
    "remaster" (assembly com um clipe completo e audioAssetId, preserva o fluxo original de vídeo.
    commercialAudio exige que as fontes tenham direitos verificados),
    "scene" (program {runtime: node|python, code, width, height, frames, packages}; exige Owner/Admin e Docker),
    "template" (template = dados da cartela de marca), "decision" (escolha de mixagem com priorRevisionId,
    selectedAssetId e direction). A operação "claude" (API paga) não está disponível aqui.
    """
    if pedido.get("operation") == "claude":
        raise StudiosError("A operação claude usa a API paga; aqui você mesmo dirige pelas outras operações.")
    doc = document(document_id)
    row = call("POST", f"/studios/v1/video/documents/{document_id}/direction", idempotent=True,
               json_body={**pedido, "expectedRevision": doc["revision"]})
    return wait_revision(document_id, row["id"], aguardar_segundos) if row["status"] in {"queued", "running"} else row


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
    """Consulta a ficha de som de uma cena, com sugestões, ou salva um plano explicitamente dirigido."""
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
def salvar_ficha_cena(document_id: str, ficha: dict) -> dict:
    """Salva a ficha de uma cena com seu ID e, quando disponível, um intervalo de evidência no material."""
    doc = document(document_id)
    saved = call("PUT", f"/studios/v1/video/documents/{document_id}/direction/scene-cards",
                 json_body={"expectedRevision": doc["revision"], "card": ficha})
    return {"revision": saved["revision"], "cardId": ficha["id"]}


@server.tool()
def mixar_ficha_de_som(document_id: str, cena_id: str, janela: dict | None = None, faixas: bool = False,
                       aguardar_segundos: int = 300) -> dict:
    """Mixa a ficha da cena no rascunho atual. Para ouvir uma prévia WAV, envie startFrame e endFrame em janela."""
    doc = document(document_id)
    route = f"/studios/v1/video/documents/{document_id}/direction/scene-cards/{cena_id}/sound/render"
    row = call("POST", route, idempotent=True, json_body={
        "expectedRevision": doc["revision"], "window": janela, "exportStems": faixas,
    })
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
    job = wait_job(job["id"], aguardar_segundos)
    return {"jobId": job["id"], "status": job["status"], "progress": job.get("progress"),
            "assetId": (job.get("result") or {}).get("assetId"), "result": job.get("result"),
            "error": job.get("errorCode") and {"code": job.get("errorCode"), "message": job.get("errorMessage")}}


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
