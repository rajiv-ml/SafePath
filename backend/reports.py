"""Private SafePath receipts and local operator updates."""

import argparse
import asyncio
import hashlib
import json
import math
import os
import secrets
import sqlite3
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from dotenv import dotenv_values
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import UUID4, BaseModel, ConfigDict, Field, ValidationError, model_validator
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

if __package__:
    from .auth import session_key, user
    from .uploads import prepare_image, upload_form
else:
    from auth import session_key, user
    from uploads import prepare_image, upload_form

DEFAULT_DB = Path(__file__).parent / "data" / "reports.sqlite3"
TRANSITIONS = {
    "submitted": ("reviewing",),
    "reviewing": ("resolved", "closed"),
    "resolved": (),
    "closed": (),
}


class Report(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)
    request_id: UUID4
    location: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=5, max_length=1200)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    public_city: Literal["Delhi", "Mumbai", "Bengaluru", "Chennai"] | None = None
    public_road: str | None = Field(default=None, min_length=3, max_length=90)

    @model_validator(mode="after")
    def coordinates(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Provide both coordinates.")
        if (self.public_city is None) != (self.public_road is None):
            raise ValueError("Provide both public fields.")
        return self


class Nearby(BaseModel):
    latitude: float = Field(ge=-90, le=90, allow_inf_nan=False)
    longitude: float = Field(ge=-180, le=180, allow_inf_nan=False)


class Lookup(BaseModel):
    receipt: str = Field(pattern=r"^SP-[A-Za-z0-9_-]{22}$")


@contextmanager
def database(path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path, timeout=5)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        db.executescript("""
            CREATE TABLE IF NOT EXISTS reports (
                id INTEGER PRIMARY KEY, request_id TEXT UNIQUE NOT NULL,
                fingerprint TEXT NOT NULL, receipt TEXT UNIQUE NOT NULL,
                location TEXT NOT NULL, description TEXT NOT NULL,
                latitude REAL, longitude REAL, photo BLOB
            );
            CREATE TABLE IF NOT EXISTS sessions (
                digest TEXT PRIMARY KEY, subject TEXT NOT NULL, expires INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS ownership (
                report_id INTEGER PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
                subject TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS by_subject ON ownership(subject, report_id);
            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY, report_id INTEGER NOT NULL REFERENCES reports(id),
                status TEXT NOT NULL, at TEXT NOT NULL, actor TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS report_events ON events(report_id, id);
            CREATE TABLE IF NOT EXISTS assessments (
                id INTEGER PRIMARY KEY, report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
                potholes INTEGER CHECK(potholes >= 0), road_type TEXT,
                actor TEXT NOT NULL, at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS assessment_history ON assessments(report_id, id);
            CREATE TABLE IF NOT EXISTS public_roads (
                report_id INTEGER PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
                city TEXT NOT NULL, road TEXT NOT NULL, lat REAL, lng REAL
            );
            CREATE INDEX IF NOT EXISTS private_coordinates ON reports(latitude, longitude);
            CREATE INDEX IF NOT EXISTS public_coordinates ON public_roads(lat, lng);
        """)
        yield db


def record_event(db, report_id, status, actor):
    db.execute("INSERT INTO events(report_id, status, at, actor) VALUES (?, ?, ?, ?)",
               (report_id, status, datetime.now(timezone.utc).isoformat(), actor))


def history(db, receipt):
    events = db.execute("""
        SELECT status, at FROM events JOIN reports ON reports.id = events.report_id
        WHERE receipt = ? ORDER BY events.id
    """, (receipt,)).fetchall()
    if not events:
        raise HTTPException(404, "Receipt not found.")
    return {"receipt": receipt, "events": [dict(event) for event in events]}


def lookup(path, receipt):
    with database(path) as db:
        return history(db, receipt)


def submit(path, form, key=None):
    fields = dict(form)
    if len(fields) != len(form.multi_items()):
        raise HTTPException(422, "Duplicate fields.")
    photo = fields.pop("file", None)
    try:
        report = Report.model_validate(fields)
    except ValidationError:
        raise HTTPException(422, "Check the report fields and coordinates.") from None
    image = None
    if photo is not None:
        if not isinstance(photo, UploadFile):
            raise HTTPException(422, "Expected a photo.")
        image, _ = prepare_image(photo)

    # Preserve retry fingerprints for private submissions from earlier clients.
    excluded = {"public_city", "public_road"} if not report.public_city else set()
    digest = hashlib.sha256(report.model_dump_json(exclude=excluded).encode())
    digest.update(image or b"")
    fingerprint = digest.hexdigest()
    with database(path) as db:
        # Serialize the check and insert so simultaneous retries share one receipt.
        db.execute("BEGIN IMMEDIATE")
        subject = user(db, key)
        if subject:
            fingerprint = hashlib.sha256((subject + ":" + fingerprint).encode()).hexdigest()
        existing = db.execute("SELECT receipt, fingerprint FROM reports WHERE request_id = ?",
                              (str(report.request_id),)).fetchone()
        if existing:
            if existing["fingerprint"] != fingerprint:
                raise HTTPException(409, "This submission ID was already used.")
            return history(db, existing["receipt"]), 200
        receipt = "SP-" + secrets.token_urlsafe(16)
        row = db.execute("""
            INSERT INTO reports(request_id, fingerprint, receipt, location, description,
                                latitude, longitude, photo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (str(report.request_id), fingerprint, receipt, report.location, report.description,
              report.latitude, report.longitude, image))
        if subject:
            db.execute("INSERT INTO ownership VALUES (?, ?)", (row.lastrowid, subject))
        record_event(db, row.lastrowid, "submitted", "resident")
        if report.public_city:
            db.execute("""
                INSERT INTO public_roads(report_id, city, road, lat, lng)
                VALUES (?, ?, ?, ROUND(?, 2), ROUND(?, 2))
            """, (row.lastrowid, report.public_city, report.public_road,
                  report.latitude, report.longitude))
        return history(db, receipt), 201


def public_reports(path):
    # Never join the private attachments, coordinates, receipt or note fields.
    with database(path) as db:
        rows = db.execute("""
            SELECT p.report_id AS id, p.city, p.road, p.lat, p.lng, e.status, e.at
            FROM public_roads p JOIN events e ON e.id = (
                SELECT MAX(id) FROM events WHERE report_id = p.report_id
            ) ORDER BY p.report_id DESC
        """)
        return [dict(row) for row in rows]


PUBLIC_RADIUS_M = 1000
DUPLICATE_RADIUS_M = 30
EARTH_M = 6_371_000


def nearby_reports(path, point):
    with database(path) as db:
        return nearby(db, point, PUBLIC_RADIUS_M)


def nearby(db, point, radius, *, operator_id=None):
    # Index the latitude band first. Longitude wraps at the antimeridian.
    delta = math.degrees(radius / EARTH_M)
    matches = []
    bounds = (point.latitude - delta, point.latitude + delta)
    if operator_id is None:
        rows = db.execute("""
            SELECT p.report_id, p.road, p.city, p.lat, p.lng
            FROM public_roads p
            WHERE p.lat BETWEEN ? AND ? AND p.lng IS NOT NULL
              AND (SELECT status FROM events WHERE report_id = p.report_id
                   ORDER BY id DESC LIMIT 1) IN ('submitted', 'reviewing')
        """, bounds)
    else:
        rows = db.execute("""
            SELECT r.id AS report_id, r.latitude AS lat, r.longitude AS lng
            FROM reports r WHERE r.latitude BETWEEN ? AND ? AND r.longitude IS NOT NULL
              AND r.id != ? AND (SELECT status FROM events WHERE report_id = r.id
                   ORDER BY id DESC LIMIT 1) IN ('submitted', 'reviewing')
        """, (*bounds, operator_id))
    for row in rows:
        a = (math.sin(math.radians(row["lat"] - point.latitude) / 2) ** 2
             + math.cos(math.radians(point.latitude)) * math.cos(math.radians(row["lat"]))
             * math.sin(math.radians(row["lng"] - point.longitude) / 2) ** 2)
        distance = 2 * EARTH_M * math.asin(math.sqrt(min(1, a)))
        if distance <= radius:
            match = {"id": row["report_id"], "meters": distance}
            if operator_id is None:
                match.update(road=row["road"], city=row["city"])
            matches.append(match)
    matches.sort(key=lambda item: (item["meters"], item["id"]))
    return {"radius": radius, "matches": matches[:5]}


async def storage_call(fn, *args):
    try:
        return await run_in_threadpool(fn, *args)
    except (OSError, sqlite3.Error):
        raise HTTPException(503, "Report storage is unavailable.") from None


def report_router(db_path: str | None, origins=()) -> APIRouter:
    path = Path(db_path or DEFAULT_DB)
    router = APIRouter(prefix="/reports", tags=["Road reports"])
    slots = asyncio.Semaphore(2)
    schema = Report.model_json_schema()
    schema["properties"]["file"] = {"type": "string", "format": "binary"}

    @router.post("", openapi_extra={"requestBody": {"required": True, "content": {
        "multipart/form-data": {"schema": schema}
    }}}, responses={201: {"description": "Report saved"}})
    async def create_report(request: Request, response: Response):
        if slots.locked():
            raise HTTPException(429, "Please retry shortly.")
        key = session_key(request)
        if key and request.headers.get("origin") not in origins:
            raise HTTPException(403, "Unrecognized origin.")
        async with slots, upload_form(request, fields=7) as form:
            result, response.status_code = await storage_call(submit, path, form, key)
        response.headers["Cache-Control"] = "no-store"
        return result

    @router.get("/public")
    async def published(response: Response):
        response.headers["Cache-Control"] = "no-store"
        return await storage_call(public_reports, path)

    @router.post("/nearby")
    async def nearby(body: Nearby, response: Response):
        response.headers["Cache-Control"] = "no-store"
        return await storage_call(nearby_reports, path, body)

    @router.post("/status")
    async def report_status(body: Lookup, response: Response):
        # Keep receipt codes out of URLs and access logs.
        response.headers["Cache-Control"] = "no-store"
        return await storage_call(lookup, path, body.receipt)

    return router


def change_status(db, report_id, status, actor):
    db.execute("BEGIN IMMEDIATE")
    latest = db.execute("SELECT status FROM events WHERE report_id = ? ORDER BY id DESC LIMIT 1",
                        (report_id,)).fetchone()
    if not latest or status not in TRANSITIONS[latest["status"]] or not actor.strip():
        raise ValueError("Unknown report, invalid transition or missing operator name.")
    record_event(db, report_id, status, actor.strip())


ROAD_POINTS = {"local": 5, "collector": 10, "arterial": 20}


def assess(db, report_id, actor, potholes=None, road_type=None):
    if not actor.strip() or (potholes is None and road_type is None):
        raise ValueError("Supply a reviewer and at least one observation.")
    if potholes is not None and not 0 <= potholes <= 10000:
        raise ValueError("Pothole count must be between 0 and 10000.")
    if road_type is not None and road_type not in ROAD_POINTS:
        raise ValueError("Unknown road type.")
    db.execute("BEGIN IMMEDIATE")
    latest = db.execute("SELECT status FROM events WHERE report_id=? ORDER BY id DESC LIMIT 1",
                        (report_id,)).fetchone()
    if not latest or latest["status"] not in ("submitted", "reviewing"):
        raise ValueError("Choose an open report.")
    previous = db.execute("""
        SELECT potholes, road_type FROM assessments WHERE report_id=? ORDER BY id DESC LIMIT 1
    """, (report_id,)).fetchone()
    if previous:
        if potholes is None:
            potholes = previous["potholes"]
        if road_type is None:
            road_type = previous["road_type"]
    db.execute("""
        INSERT INTO assessments(report_id, actor, potholes, road_type, at)
        VALUES (?, ?, ?, ?, ?)
    """, (report_id, actor.strip(), potholes, road_type, datetime.now(timezone.utc).isoformat()))


def priority_queue(db, now=None):
    """Rank open reports for human review using a single read snapshot."""
    now = now or datetime.now(timezone.utc)
    queue = []
    rows = db.execute("""
        SELECT r.id, r.latitude, r.longitude, e.status, a.potholes, a.road_type,
               (SELECT at FROM events WHERE report_id=r.id ORDER BY id LIMIT 1) AS submitted
        FROM reports r
        JOIN events e ON e.id=(SELECT MAX(id) FROM events WHERE report_id=r.id)
        LEFT JOIN assessments a ON a.id=(SELECT MAX(id) FROM assessments WHERE report_id=r.id)
        WHERE e.status IN ('submitted', 'reviewing')
    """)
    for row in rows:
        days = max(0, (now - datetime.fromisoformat(row["submitted"])).days)
        neighbors = None
        if row["latitude"] is not None:
            point = Nearby(latitude=row["latitude"], longitude=row["longitude"])
            neighbors = len(nearby(db, point, DUPLICATE_RADIUS_M, operator_id=row["id"])["matches"])
        points = {
            "age": min(days * 2, 40),
            "nearby": None if neighbors is None else min(neighbors * 4, 20),
            "potholes": None if row["potholes"] is None else min(row["potholes"] * 5, 20),
            "road_type": ROAD_POINTS.get(row["road_type"]),
        }
        queue.append(dict(id=row["id"], status=row["status"], submitted=row["submitted"],
                          days_open=days, nearby_up_to_five=neighbors, potholes=row["potholes"],
                          road_type=row["road_type"], points=points,
                          score=sum(n for n in points.values() if n is not None)))
    return sorted(queue, key=lambda item: (-item["score"], item["submitted"], item["id"]))


def operator():
    """Only an operator with local database access can change report status."""
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list")
    commands.add_parser("priorities")
    review = commands.add_parser("assess")
    review.add_argument("id", type=int)
    review.add_argument("--by", required=True)
    review.add_argument("--potholes", type=int)
    review.add_argument("--road-type", choices=ROAD_POINTS)
    commands.add_parser("duplicates").add_argument("id", type=int)
    update = commands.add_parser("update")
    update.add_argument("id", type=int)
    update.add_argument("status", choices=["reviewing", "resolved", "closed"])
    update.add_argument("--by", required=True)
    args = parser.parse_args()
    settings = {**dotenv_values(Path(__file__).with_name(".env")), **os.environ}
    with database(Path(settings.get("REPORT_DB_PATH") or DEFAULT_DB)) as db:
        if args.command == "priorities":
            db.execute("BEGIN")
            for item in priority_queue(db):
                print(json.dumps(item))
        elif args.command == "assess":
            try:
                assess(db, args.id, args.by, args.potholes, args.road_type)
            except ValueError as exc:
                parser.error(str(exc))
            print(f"Assessment saved for report {args.id}.")
        elif args.command == "duplicates":
            row = db.execute("SELECT latitude, longitude FROM reports WHERE id = ?", (args.id,)).fetchone()
            if not row or row["latitude"] is None:
                parser.error("No coordinates available for this report.")
            print(json.dumps(nearby(db, Nearby(**dict(row)), DUPLICATE_RADIUS_M, operator_id=args.id)))
        elif args.command == "list":
            for row in db.execute("""
                SELECT reports.id, location, description, latitude, longitude,
                       photo IS NOT NULL AS has_photo, status, at FROM reports
                JOIN events ON events.id = (
                    SELECT MAX(id) FROM events WHERE report_id = reports.id
                ) ORDER BY reports.id DESC
            """):
                print(json.dumps(dict(row)))
        else:
            try:
                change_status(db, args.id, args.status, args.by)
            except ValueError as exc:
                parser.error(str(exc))
            print(f"Report {args.id} updated to {args.status}.")


if __name__ == "__main__":
    operator()
