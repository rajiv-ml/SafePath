import asyncio
import os
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

import httpx
from PIL import Image

from backend import main, reports


class ReportTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.path = Path(folder) / "reports.sqlite3"
        self.enterContext(patch.dict(os.environ, REPORT_DB_PATH=str(self.path), ROBOFLOW_API_KEY=""))
        self.api = await self.client()
        self.fields = {
            "request_id": str(uuid.uuid4()),
            "location": "Market Road",
            "description": "Deep pothole near the bus stop",
        }

    async def client(self):
        return await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=main.create_app()), base_url="http://test"
        ))

    async def submit(self, photo=None, **changes):
        fields = {k: (None, v) for k, v in {**self.fields, **changes}.items()}
        if photo is not None:
            fields["file"] = ("camera.png", photo, "image/png")
        return await self.api.post("/reports", files=fields)

    async def test_priority_ranking_and_caps(self):
        for _ in range(7):
            await self.submit(request_id=str(uuid.uuid4()), latitude="12.97", longitude="77.6")
        now = datetime.now(timezone.utc)
        with reports.database(self.path) as db:
            db.execute("UPDATE events SET at=? WHERE report_id=2", ((now-timedelta(days=25)).isoformat(),))
        with reports.database(self.path) as db:
            reports.change_status(db, 2, "reviewing", "operator")
        with reports.database(self.path) as db:
            reports.assess(db, 2, "operator", potholes=9)
        with reports.database(self.path) as db:
            reports.assess(db, 2, "operator", road_type="arterial")
            first = reports.priority_queue(db, now)[0]
            self.assertEqual(first["id"], 2)
            self.assertEqual(first["score"], 100)
            self.assertEqual(first["days_open"], 25)
            self.assertEqual(first["points"], dict(age=40, nearby=20, potholes=20, road_type=20))
        with reports.database(self.path) as db:
            reports.change_status(db, 2, "resolved", "operator")
            self.assertNotIn(2, [r["id"] for r in reports.priority_queue(db)])
        with reports.database(self.path) as db:
            with self.assertRaises(ValueError):
                reports.assess(db, 2, "operator", potholes=1)

    async def test_priority_unknowns_privacy_and_zero(self):
        response = await self.submit(description="The photo check flagged 9 possible potholes.")
        with reports.database(self.path) as db:
            row = reports.priority_queue(db)[0]
            self.assertEqual(row["points"], dict(age=0, nearby=None, potholes=None, road_type=None))
            self.assertEqual(row["score"], 0)
            with self.assertRaises(ValueError):
                reports.assess(db, 1, "operator", potholes=-1)
            reports.assess(db, 1, "operator", potholes=0)
            self.assertEqual(reports.priority_queue(db)[0]["points"]["potholes"], 0)
        self.assertEqual(reports.lookup(self.path, response.json()["receipt"]), response.json())
        self.assertEqual(reports.public_reports(self.path), [])

    async def test_nearby_only_returns_open_public_reports_in_distance_order(self):
        point = {"latitude": 12.97, "longitude": 77.60}
        for index, offset in enumerate([0, 0.0002, 0.0001, 0.01, 0, None]):
            fields = dict(request_id=str(uuid.uuid4()))
            if index:
                fields.update(public_city="Bengaluru", public_road="Market Road")
            if offset is not None:
                fields.update(latitude=str(point["latitude"]), longitude=str(77.60 + offset))
            self.assertEqual((await self.submit(**fields)).status_code, 201)
        for report_id, status in [(5, "reviewing"), (5, "resolved"), (2, "reviewing")]:
            with reports.database(self.path) as db:
                reports.change_status(db, report_id, status, "tester")
        response = await self.api.post("/reports/nearby", json=point)
        self.assertEqual(response.headers["cache-control"], "no-store")
        matches = response.json()["matches"]
        self.assertEqual([m["id"] for m in matches], [2, 3])
        self.assertEqual(set(matches[0]), {"id", "road", "city", "meters"})
        with reports.database(self.path) as db:
            result = reports.nearby(db, reports.Nearby(**point), reports.DUPLICATE_RADIUS_M, operator_id=1)
        matches = result["matches"]
        self.assertEqual([m["id"] for m in matches], [3, 2])
        self.assertAlmostEqual(matches[0]["meters"], 10.84, delta=0.1)
        self.assertEqual(set(matches[0]), {"id", "meters"})
        invalid = await self.api.post("/reports/nearby", json={**point, "latitude": 91})
        self.assertEqual(invalid.status_code, 422)

    async def test_persistence_and_operator_history(self):
        result = await self.submit()
        self.assertEqual(result.status_code, 201)
        receipt = result.json()["receipt"]
        self.assertEqual(result.headers["cache-control"], "no-store")
        with reports.database(self.path) as db:
            row = db.execute("SELECT * FROM reports").fetchone()
            self.assertIsNone(row["photo"])
            self.assertEqual(row["location"], self.fields["location"])
            reports.change_status(db, row["id"], "reviewing", "operator")
        with reports.database(self.path) as db:
            reports.change_status(db, row["id"], "resolved", "reviewer")
        restarted = await self.client()
        response = await restarted.post("/reports/status", json={"receipt": receipt})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(set(data), {"receipt", "events"})
        self.assertTrue(all(set(event) == {"status", "at"} for event in data["events"]))
        self.assertEqual([event["status"] for event in data["events"]],
                         ["submitted", "reviewing", "resolved"])
        self.assertEqual((await self.submit()).json(), data)

    async def test_concurrent_retry(self):
        first, second = await asyncio.gather(self.submit(), self.submit())
        self.assertCountEqual([first.status_code, second.status_code], [200, 201])
        self.assertEqual(first.json(), second.json())
        self.assertEqual((await self.submit(location="Another road")).status_code, 409)
        with reports.database(self.path) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM events").fetchone()[0], 1)

    async def test_separate_receipts_and_unknown_code(self):
        first = await self.submit()
        second = await self.submit(request_id=str(uuid.uuid4()))
        self.assertNotEqual(first.json()["receipt"], second.json()["receipt"])
        unknown = await self.api.post("/reports/status", json={"receipt": "SP-" + "a"*22})
        self.assertEqual(unknown.status_code, 404)
        self.assertEqual((await self.api.post("/reports/status", json={"receipt": "1"})).status_code, 422)

    async def test_validated_attachment_and_coordinates(self):
        photo = BytesIO()
        exif = Image.Exif()
        exif[315] = "private"
        Image.new("RGB", (20, 15)).save(photo, "PNG", exif=exif)
        result = await self.submit(photo.getvalue(), latitude="12.96", longitude="77.58")
        self.assertEqual(result.status_code, 201)
        with reports.database(self.path) as db:
            row = db.execute("SELECT * FROM reports").fetchone()
            self.assertEqual((row["latitude"], row["longitude"]), (12.96, 77.58))
            with Image.open(BytesIO(row["photo"])) as image:
                self.assertEqual(image.format, "JPEG")
                self.assertFalse(image.getexif())

    async def test_rejected_fields(self):
        for changes in ({"location": "   "}, {"description": "x"}, {"latitude": "5"},
                        {"latitude": "91", "longitude": "12"}, {"request_id": "x"},
                        {"status": "resolved"}, {"description": "x"*1201}):
            self.assertEqual((await self.submit(**changes)).status_code, 422, changes)
        self.assertEqual((await self.submit(b"not a photo")).status_code, 422)
        self.assertFalse(self.path.exists())

    async def test_no_public_transition_or_skipped_review(self):
        await self.submit()
        self.assertEqual((await self.api.patch("/reports/1", json={"status": "resolved"})).status_code, 404)
        with self.assertRaises(ValueError), reports.database(self.path) as db:
            reports.change_status(db, 1, "resolved", "operator")

    async def test_storage_failure(self):
        self.path.mkdir()
        response = await self.submit()
        self.assertEqual(response.status_code, 503)
        self.assertNotIn(str(self.path), response.text)

    async def test_public_map_is_opt_in_and_excludes_private_details(self):
        await self.submit()
        self.assertEqual((await self.api.get("/reports/public")).json(), [])
        fields = dict(public_city="Bengaluru", public_road="Outer Ring Road",
                      latitude="12.96674", longitude="77.61999", request_id=str(uuid.uuid4()))
        first = await self.submit(**fields)
        self.assertEqual(first.status_code, 201)
        self.assertEqual((await self.submit(**fields)).status_code, 200)
        with reports.database(self.path) as db:
            reports.change_status(db, 2, "reviewing", "private reviewer")
        report, = (await self.api.get("/reports/public")).json()
        self.assertEqual(set(report), {"id", "city", "road", "lat", "lng", "status", "at"})
        self.assertEqual((report["lat"], report["lng"]), (12.97, 77.62))
        self.assertEqual(report["status"], "reviewing")
        self.assertEqual(report["road"], "Outer Ring Road")
        self.assertEqual((await self.submit(public_city="Delhi")).status_code, 422)
