"""Isolated browser suite. Run from the repository root as backend.tests.e2e."""
import os
import secrets
import socket
import subprocess
import tempfile
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import AsyncMock, patch

import uvicorn

from backend import main, operator_console


@contextmanager
def serve(factory):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        host = "127.0.0.1:" + str(sock.getsockname()[1])
        server = uvicorn.Server(uvicorn.Config(factory(host), log_level="error", proxy_headers=False))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(200):
                if server.started:
                    break
                time.sleep(.05)
            if not server.started:
                raise RuntimeError("Test server failed to start")
            yield "http://" + host
        finally:
            server.should_exit = True
            thread.join(timeout=10)


def run():
    with tempfile.TemporaryDirectory() as tmp:
        db = Path(tmp) / "test.sqlite3"
        code = secrets.token_urlsafe(24)
        provider = AsyncMock()
        provider.infer_async.return_value = {"predictions": [
            {"class": "pothole", "confidence": score, "width": 40, "height": 20, "x": x, "y": 120}
            for score, x in [(0.45, 60), (0.81, 180), (0.44, 300)]
        ]}

        def console(host):
            operator_console.HOST = host
            return operator_console.create_console(db, code, "test-reviewer")

        with patch.dict(os.environ, REPORT_DB_PATH=str(db), GOOGLE_CLIENT_ID="test-client",
                        ROBOFLOW_API_KEY="test-only", ALLOWED_ORIGINS="http://127.0.0.1:4173",
                        SAFEPATH_ENV="development"), patch.object(main, "make_client", return_value=provider), \
                patch("backend.auth.verify_oauth2_token", return_value={"sub": "test-user"}), \
                serve(lambda _: main.create_app()) as api, serve(console) as admin:
            subprocess.run(["node", "backend/tests/e2e.mjs"], check=True, timeout=240,
                           env=dict(os.environ, VITE_API_URL=api, VITE_BASE_PATH="/",
                                    TEST_ADMIN=admin, TEST_CODE=code, TEST_BUILD=str(Path(tmp)/"site")))
            if provider.infer_async.await_count != 1:
                raise AssertionError("Expected one detector call including slider adjustments")


if __name__ == "__main__":
    run()
