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
         params: Any = None, idempotent: bool = False, raw: bool = False, timeout: float = 120) -> Any:
    assert_loopback(ORIGIN)
    headers = {"Authorization": "Bearer " + bridge_token()}
    if idempotent:
        headers["Idempotency-Key"] = "mcp-" + uuid.uuid4().hex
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
    "mix" (assembly + layers [{assetId, role: voice|music|effect, offsetFrames, gainDb}], musicDucking opcional),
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
