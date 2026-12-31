import tempfile
import unittest
from pathlib import Path

import httpx

from backend.operator_console import HOST, create_console
from backend.reports import database, record_event


class ConsoleTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        path = Path(directory) / "test.db"
        with database(path) as db:
            db.execute("""INSERT INTO reports(request_id,fingerprint,receipt,location,description,photo)
                        VALUES('request','fingerprint','private-receipt','Main Road','Test',?)""",
                       (b"photo",))
            record_event(db, 1, "submitted", "resident")
        self.api = await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=create_console(path, "temporary", "reviewer")),
            base_url="http://" + HOST))

    async def test_access(self):
        self.assertEqual((await self.api.get("/")).status_code, 200)
        for route in ["/api/reports", "/api/reports/1", "/api/reports/1/photo"]:
            self.assertEqual((await self.api.get(route)).status_code, 401)
        for action in ["assessment", "status"]:
            self.assertEqual((await self.api.post("/api/reports/1/" + action)).status_code, 401)
        self.api.headers["authorization"] = "Bearer temporary"
        for headers in [{"origin": "http://localhost:5173"}, {"host": "example.org"}]:
            self.assertEqual((await self.api.get("/api/reports", headers=headers)).status_code, 403)

    async def test_review(self):
        self.api.headers["authorization"] = "Bearer temporary"
        response = await self.api.get("/api/reports")
        self.assertNotIn("private-receipt", response.text)
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual((await self.api.get("/api/reports/1/photo")).content, b"photo")
        base = "/api/reports/1"
        review = await self.api.post(base + "/assessment", json={"potholes": 2, "road_type": "local"})
        self.assertEqual(review.status_code, 200)
        self.assertEqual((await self.api.get("/api/reports")).json()[0]["priority"]["score"], 15)
        for status, expected in [("resolved", 409), ("reviewing", 200), ("closed", 200), ("reviewing", 409)]:
            result = await self.api.post(base + "/status", json={"status": status})
            self.assertEqual(result.status_code, expected)
        self.assertEqual(len((await self.api.get(base)).json()["events"]), 3)
