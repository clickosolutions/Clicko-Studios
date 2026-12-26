"""Opt-in: isolated real browser, Express and ASGI with temporary test storage."""
import os
import secrets
import socket
import subprocess
import threading
import time
from pathlib import Path

import pytest


@pytest.mark.skipif(os.environ.get("CLICKO_LIBRARY_CHROME") != "1", reason="Requires local Chrome and npm ci")
def test_signed_browser_roundtrip(monkeypatch):
    import uvicorn
    from app.studio_app import app

    secret = secrets.token_hex(32)
    monkeypatch.setenv("CLICKO_STUDIOS_BRIDGE_SECRET", secret)
    monkeypatch.setenv("NODE_ENV", "test")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        server = uvicorn.Server(uvicorn.Config(app, log_level="error", access_log=False))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic() + 30
            while not server.started and thread.is_alive() and time.monotonic() < deadline:
                time.sleep(0.05)
            assert server.started
            subprocess.run(["node", "--import", "tsx", "scripts/qa-library-browser.mjs", str(sock.getsockname()[1])],
                           cwd=Path(__file__).resolve().parents[2], check=True, timeout=150)
        finally:
            server.should_exit = True
            thread.join(10)
            assert not thread.is_alive()
