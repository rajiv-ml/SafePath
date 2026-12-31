"""Google sign-in and revocable, opaque SafePath sessions."""
import hashlib
import secrets
import time

from fastapi import APIRouter, HTTPException, Request, Response
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2.id_token import verify_oauth2_token
from pydantic import BaseModel, Field

TTL = 7 * 86400


class Credential(BaseModel):
    credential: str = Field(min_length=1, max_length=8192)


def cookie_name(request):
    if request.url.hostname in ("localhost", "127.0.0.1") and request.url.scheme == "http":
        return "sp_local"
    return "__Host-sp"


def session_key(request):
    value = request.cookies.get(cookie_name(request))
    return hashlib.sha256(value.encode()).hexdigest() if value else None


def user(db, key):
    if not key:
        return None
    row = db.execute("SELECT subject FROM sessions WHERE digest=? AND expires>?",
                     (key, int(time.time()))).fetchone()
    return row["subject"] if row else None


def auth_router(path, database, client_id, origins):
    router = APIRouter(prefix="/auth")

    def check_origin(request):
        if request.headers.get("origin") not in origins:
            raise HTTPException(403, "Unrecognized origin.")

    @router.get("/session")
    def session(request: Request, response: Response):
        response.headers["Cache-Control"] = "no-store"
        with database(path) as db:
            subject = user(db, session_key(request))
            reports = db.execute("""
                SELECT r.id, r.location, e.status, e.at
                FROM ownership o JOIN reports r ON r.id=o.report_id
                JOIN events e ON e.id=(SELECT MAX(id) FROM events WHERE report_id=r.id)
                WHERE o.subject=? ORDER BY r.id DESC
            """, (subject,)).fetchall() if subject else []
        return {"clientId": client_id, "signedIn": bool(subject), "reports": [dict(r) for r in reports]}

    @router.post("/google")
    def login(body: Credential, request: Request, response: Response):
        check_origin(request)
        if not client_id:
            raise HTTPException(503, "Google sign-in is not configured.")
        try:
            claims = verify_oauth2_token(body.credential, GoogleRequest(), audience=client_id)
        except (ValueError, GoogleAuthError):
            raise HTTPException(401, "Google sign-in failed.") from None
        subject = claims.get("sub")
        if not isinstance(subject, str) or not subject:
            raise HTTPException(401, "Missing account identifier.")
        token = secrets.token_urlsafe(32)
        now = int(time.time())
        with database(path) as db:
            db.execute("DELETE FROM sessions WHERE digest=? OR expires<=?", (session_key(request), now))
            db.execute("INSERT INTO sessions VALUES (?, ?, ?)",
                       (hashlib.sha256(token.encode()).hexdigest(), subject, now + TTL))
        name = cookie_name(request)
        response.set_cookie(name, token, max_age=TTL, httponly=True, secure=name.startswith("__Host-"),
                            samesite="lax", path="/")
        response.headers["Cache-Control"] = "no-store"
        return {"ok": True}

    @router.post("/logout")
    def logout(request: Request, response: Response):
        check_origin(request)
        with database(path) as db:
            db.execute("DELETE FROM sessions WHERE digest=?", (session_key(request),))
        name = cookie_name(request)
        response.delete_cookie(name, secure=name.startswith("__Host-"), httponly=True)
        return {"ok": True}

    return router
