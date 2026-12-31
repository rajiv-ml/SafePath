"""SafePath road photo inference API."""

import asyncio
import base64
import logging
import os
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import dotenv_values
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from inference_sdk import InferenceConfiguration, InferenceHTTPClient
from inference_sdk.http.errors import HTTPCallErrorError
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers, MutableHeaders, UploadFile

if __package__:
    from .reports import report_router, database, DEFAULT_DB
    from .auth import auth_router
    from .uploads import prepare_image, upload_form
else:  # uvicorn main:app from the backend directory
    from reports import report_router, database, DEFAULT_DB
    from auth import auth_router
    from uploads import prepare_image, upload_form

logger = logging.getLogger(__name__)
DEFAULT_ORIGINS = (
    "http://localhost:3000,http://127.0.0.1:3000,"
    "http://localhost:5173,http://127.0.0.1:5173,"
    "http://localhost:4173,http://127.0.0.1:4173"
)
MODEL_ID = "new-pothole-detection-q0t2r/2"
DETECTION_THRESHOLD = 0.45
INFERENCE_TIMEOUT = 30
MAX_CONCURRENT = 2


class Dimensions(BaseModel):
    model_config = ConfigDict(strict=True, allow_inf_nan=False)
    width: float = Field(gt=0)
    height: float = Field(gt=0)


class Box(Dimensions):
    label: str = Field(alias="class", pattern=r"(?i)^pot[ _-]?holes?$")
    x: float
    y: float
    confidence: float = Field(ge=0, le=1)


class DetectionResult(BaseModel):
    image: Dimensions
    predictions: list[Box]


def validate_result(data: object, size: tuple[int, int]) -> DetectionResult:
    if not isinstance(data, dict) or data.get("error"):
        raise ValueError("Invalid inference result")
    result = DetectionResult.model_validate({
        "image": data.get("image", {"width": size[0], "height": size[1]}),
        "predictions": data.get("predictions"),
    })
    for box in result.predictions:
        if not (
            -box.width / 2 < box.x < result.image.width + box.width / 2
            and -box.height / 2 < box.y < result.image.height + box.height / 2
        ):
            raise ValueError("Box outside the image")
    return result


def encoded_image(file: UploadFile) -> tuple[str, tuple[int, int]]:
    data, size = prepare_image(file)
    return base64.b64encode(data).decode("ascii"), size


async def read_photo(request: Request) -> tuple[str, tuple[int, int]]:
    async with upload_form(request) as form:
        file = form.get("file")
        if not isinstance(file, UploadFile):
            raise HTTPException(422, "A photo is required in the file field.")
        return await run_in_threadpool(encoded_image, file)


def make_client(key: str) -> InferenceHTTPClient:
    client = InferenceHTTPClient(api_url="https://serverless.roboflow.com", api_key=key)
    return client.configure(InferenceConfiguration(api_key_transport="header", confidence_threshold=0.05))


async def detect(client: InferenceHTTPClient, photo: str, size: tuple[int, int], *, model_id=MODEL_ID):
    try:
        async with asyncio.timeout(INFERENCE_TIMEOUT):
            data = await client.infer_async(photo, model_id=model_id)
    except TimeoutError:
        raise HTTPException(504, "Detection timed out.") from None
    except HTTPCallErrorError as exc:
        logger.warning("Inference provider returned HTTP %s", exc.status_code)
        if exc.status_code == 429:
            raise HTTPException(429, "Detector is busy.") from None
        if exc.status_code in (401, 403):
            raise HTTPException(503, "Detector is unavailable.") from None
        raise HTTPException(502, "Detection failed.") from None
    except Exception as exc:
        # SDK exceptions may contain request details. Log only the exception type.
        logger.warning("Inference failed (%s)", type(exc).__name__)
        raise HTTPException(502, "Detection failed.") from None

    try:
        return validate_result(data, size)
    except ValueError:
        raise HTTPException(502, "Invalid detection result.") from None


# Parsing the stream directly keeps the byte limit ahead of multipart spooling.
UPLOAD_SCHEMA = {
    "requestBody": {
        "required": True,
        "content": {"multipart/form-data": {"schema": {
            "type": "object",
            "required": ["file"],
            "properties": {"file": {"type": "string", "format": "binary"}},
        }}},
    }
}


def browser_origins(settings):
    mode = (settings.get("SAFEPATH_ENV") or "development").strip().lower()
    if mode not in {"development", "production"}:
        raise ValueError("SAFEPATH_ENV must be development or production.")
    configured = (settings.get("ALLOWED_ORIGINS") or "").strip()
    if mode == "production" and not configured:
        raise ValueError("Set ALLOWED_ORIGINS explicitly in production.")
    origins = []
    for raw in (configured or DEFAULT_ORIGINS).split(","):
        origin = raw.strip().removesuffix("/")
        parsed = urlsplit(origin)
        local = mode == "development" and parsed.hostname in {"localhost", "127.0.0.1", "::1"}
        if (not parsed.hostname or parsed.username is not None or "*" in origin
                or parsed.path or parsed.query or parsed.fragment
                or any(c.isspace() for c in origin)
                or parsed.scheme not in ({"http", "https"} if local else {"https"})):
            raise ValueError("Expected exact HTTPS origins or local development URLs.")
        if parsed.port == 0:
            raise ValueError("Invalid origin port.")
        origins.append(origin)
    return origins


class PrivacyHeaders:
    """Apply response policy without wrapping or buffering multipart streams."""

    def __init__(self, app, origins):
        self.app = app
        self.origins = origins

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def respond(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["Cache-Control"] = "no-store"
                headers["X-Content-Type-Options"] = "nosniff"
                headers["Referrer-Policy"] = "no-referrer"
            await send(message)

        origin = Headers(scope=scope).get("origin")
        if origin is not None and origin not in self.origins:
            response = JSONResponse({"detail": "Unrecognized origin."}, status_code=403)
            return await response(scope, receive, respond)
        await self.app(scope, receive, respond)


def create_app() -> FastAPI:
    settings = {**dotenv_values(Path(__file__).with_name(".env")), **os.environ}
    key = (settings.get("ROBOFLOW_API_KEY") or "").strip()
    client = make_client(key) if key else None
    if client is None:
        logger.warning("ROBOFLOW_API_KEY is missing. Detection is disabled.")
    origins = browser_origins(settings)
    app = FastAPI(title="SafePath API")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["POST", "GET"],
        allow_headers=["Content-Type"],
    )
    slots = asyncio.Semaphore(MAX_CONCURRENT)
    path = settings.get("REPORT_DB_PATH")
    app.include_router(report_router(path, origins))
    app.include_router(auth_router(Path(path or DEFAULT_DB), database,
                                   (settings.get("GOOGLE_CLIENT_ID") or "").strip(), origins))

    @app.exception_handler(RequestValidationError)
    async def invalid_input(request: Request, exc: RequestValidationError):
        # The default validation payload can include submitted codes and coordinates.
        return JSONResponse({"detail": "Check the submitted fields."}, status_code=422)

    app.add_middleware(PrivacyHeaders, origins=origins)

    @app.get("/")
    async def health():
        return {"message": "SafePath ML Inference API running"}

    @app.get("/ready")
    async def ready():
        if client is None:
            raise HTTPException(503, "Detector is not configured.")
        return {"status": "configured"}

    @app.post("/predict/", openapi_extra=UPLOAD_SCHEMA)
    async def predict(request: Request) -> DetectionResult:
        if client is None:
            raise HTTPException(503, "Detector is not configured.")
        if slots.locked():
            raise HTTPException(429, "Detector is busy.", headers={"Retry-After": "2"})
        async with slots:
            photo, size = await read_photo(request)
            result = await detect(client, photo, size)
            # Keep review candidates for local filtering. Benchmarks bypass this floor.
            result.predictions = [box for box in result.predictions if box.confidence >= DETECTION_THRESHOLD]
            return result

    return app


app = create_app()
