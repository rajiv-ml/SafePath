import os
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

import httpx
from backend import main, reports


class AccountTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.path = Path(self.enterContext(tempfile.TemporaryDirectory())) / "account.sqlite"
        self.origin = "https://app.example"
        self.enterContext(patch.dict(os.environ, REPORT_DB_PATH=str(self.path),
                                     GOOGLE_CLIENT_ID="test-client", ALLOWED_ORIGINS=self.origin,
                                     ROBOFLOW_API_KEY=""))
        self.api = await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=main.create_app()), base_url="https://api.example",
            headers={"origin": self.origin}))
        self.verify = self.enterContext(patch("backend.auth.verify_oauth2_token"))

    async def login(self, name):
        self.verify.return_value = {"sub": name}
        response = await self.api.post("/auth/google", json={"credential": "test"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.verify.call_args.kwargs["audience"], "test-client")
        self.assertEqual(response.headers["access-control-allow-credentials"], "true")
        for attribute in ("HttpOnly", "Secure", "SameSite=lax"):
            self.assertIn(attribute, response.headers["set-cookie"])

    async def submit(self, location):
        result = await self.api.post("/reports", files={
            "request_id": (None, str(uuid.uuid4())), "location": (None, location),
            "description": (None, "Pothole at crossing")})
        self.assertEqual(result.status_code, 201)

    async def session(self):
        response = await self.api.get("/auth/session")
        self.assertEqual(response.headers["cache-control"], "no-store")
        return response.json()

    async def test_history_and_logout(self):
        await self.submit("Guest road")
        await self.login("alice")
        await self.submit("Alice road")
        await self.login("bob")
        self.assertEqual((await self.session())["reports"], [])
        await self.submit("Bob road")
        await self.login("alice")
        history = (await self.session())["reports"]
        self.assertEqual([r["location"] for r in history], ["Alice road"])
        self.assertNotIn("receipt", history[0])
        self.assertEqual((await self.api.post("/auth/logout")).status_code, 200)
        self.assertFalse((await self.session())["signedIn"])
        with reports.database(self.path) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0], 0)

    async def test_origin_verification_and_expiry(self):
        headers = {"origin": "https://other.example"}
        bad = await self.api.post("/auth/google", headers=headers, json={"credential":"bad"})
        self.assertEqual(bad.status_code, 403)
        self.verify.assert_not_called()
        self.verify.side_effect = ValueError()
        bad = await self.api.post("/auth/google", json={"credential":"bad"})
        self.assertEqual(bad.status_code, 401)
        self.verify.side_effect = None
        await self.login("alice")
        self.assertEqual((await self.api.post("/auth/logout", headers=headers)).status_code, 403)
        self.assertEqual((await self.api.post("/reports", headers=headers)).status_code, 403)
        with reports.database(self.path) as db:
            db.execute("UPDATE sessions SET expires=0")
        self.assertFalse((await self.session())["signedIn"])
