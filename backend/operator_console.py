"""Separate, loopback-only SafePath operator console."""
import getpass
import os
import secrets
from pathlib import Path
from typing import Literal

import uvicorn
from dotenv import dotenv_values
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel

from .reports import (DEFAULT_DB, DUPLICATE_RADIUS_M, TRANSITIONS, Nearby, assess,
                      change_status, database, nearby, priority_queue)

UI = Path(__file__).with_name("operator_ui")
PUBLIC = UI.parent.parent / "public"
HOST = "127.0.0.1:8010"


class Update(BaseModel):
    status: Literal["reviewing", "resolved", "closed"]


class Assessment(BaseModel):
    potholes: int | None = None
    road_type: Literal["local", "collector", "arterial"] | None = None


def create_console(path, code, actor):
    app = FastAPI(openapi_url=None)
    assets = {"index.html": UI / "index.html", "console.js": UI / "console.js",
              "console.css": UI / "console.css", "logo.webp": PUBLIC / "safepath-160.webp",
              "inter.woff2": PUBLIC / "fonts/inter-latin-wght-normal.woff2"}

    @app.middleware("http")
    async def guard(request: Request, handle):
        if (request.headers.get("host") != HOST or
                request.headers.get("origin") not in (None, "http://" + HOST)):
            return Response(status_code=403)
        if request.url.path not in {"/", *("/" + name for name in assets)}:
            supplied = request.headers.get("authorization", "").encode()
            if not secrets.compare_digest(supplied, ("Bearer " + code).encode()):
                return Response(status_code=401)
        response = await handle(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; "
            "base-uri 'none'; form-action 'none'; object-src 'none'")
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.get("/")
    @app.get("/{asset}")
    def static_file(asset: str = "index.html"):
        if asset not in assets:
            raise HTTPException(404)
        return FileResponse(assets[asset])

    @app.get("/api/reports")
    def reports():
        with database(path) as db:
            db.execute("BEGIN")
            ranked = {r["id"]: r for r in priority_queue(db)}
            rows = db.execute("""
                SELECT r.id, r.location, r.description, r.latitude, r.longitude,
                       r.photo IS NOT NULL AS has_photo, e.status, e.at
                FROM reports r JOIN events e ON e.id=(
                    SELECT MAX(id) FROM events WHERE report_id=r.id)
                ORDER BY e.at DESC
            """)
            items = {r["id"]: dict(r, priority=ranked.get(r["id"]),
                                   actions=TRANSITIONS[r["status"]]) for r in rows}
            return [items[i] for i in ranked] + [r for i, r in items.items() if i not in ranked]

    @app.get("/api/reports/{rid}")
    def details(rid: int):
        with database(path) as db:
            row = db.execute("SELECT latitude,longitude FROM reports WHERE id=?", (rid,)).fetchone()
            if not row:
                raise HTTPException(404)
            matches = None
            if row["latitude"] is not None:
                matches = nearby(db, Nearby(**dict(row)), DUPLICATE_RADIUS_M, operator_id=rid)
            events = db.execute("SELECT status,at FROM events WHERE report_id=? ORDER BY id", (rid,))
            return dict(events=[dict(e) for e in events], nearby=matches)

    @app.get("/api/reports/{rid}/photo")
    def photo(rid: int):
        with database(path) as db:
            row = db.execute("SELECT photo FROM reports WHERE id=?", (rid,)).fetchone()
            if not row or not row["photo"]:
                raise HTTPException(404)
            return Response(row["photo"], media_type="image/jpeg")

    @app.post("/api/reports/{rid}/status")
    def update(rid: int, body: Update):
        with database(path) as db:
            try:
                change_status(db, rid, body.status, actor)
            except ValueError as exc:
                raise HTTPException(409, str(exc)) from None
        return {"saved": True}

    @app.post("/api/reports/{rid}/assessment")
    def review(rid: int, body: Assessment):
        with database(path) as db:
            try:
                assess(db, rid, actor, body.potholes, body.road_type)
            except ValueError as exc:
                raise HTTPException(409, str(exc)) from None
        return {"saved": True}

    return app


if __name__ == "__main__":
    settings = {**dotenv_values(UI.parent / ".env"), **os.environ}
    token = secrets.token_urlsafe(24)
    console = create_console(Path(settings.get("REPORT_DB_PATH") or DEFAULT_DB), token, getpass.getuser())
    print(f"Open http://{HOST}   Temporary operator code: {token}", flush=True)
    uvicorn.run(console, host="127.0.0.1", port=8010, access_log=False, proxy_headers=False)
