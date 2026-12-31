"""Run from the project root with python -m unittest discover -s backend/tests."""

import asyncio
import base64
import os
import unittest
from io import BytesIO
from unittest.mock import AsyncMock, patch

import httpx
from aiohttp import web
from aiohttp.test_utils import TestServer
from inference_sdk import InferenceHTTPClient
from inference_sdk.http.errors import HTTPCallErrorError
from PIL import Image

from backend import main, uploads

BOX = {"class": "pothole", "x": 10, "y": 7, "width": 6, "height": 4, "confidence": 0.8}


def photo(fmt="JPEG", size=(20, 14), **kwargs):
    stream = BytesIO()
    Image.new("RGB", size, "blue").save(stream, fmt, **kwargs)
    return stream.getvalue()


def upload(data=None, mime="image/jpeg"):
    return {"file": ("road.jpg", photo() if data is None else data, mime)}


def client_for(app):
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


class DetectorTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.provider = AsyncMock()
        self.provider.infer_async.return_value = {"predictions": []}
        self.enterContext(patch.dict(os.environ, ROBOFLOW_API_KEY="test-only", ALLOWED_ORIGINS=""))
        with patch.object(main, "make_client", return_value=self.provider):
            self.api = await self.enterAsyncContext(client_for(main.create_app()))

    async def test_no_key(self):
        with patch.dict(os.environ, ROBOFLOW_API_KEY="  "):
            async with client_for(main.create_app()) as api:
                self.assertEqual((await api.get("/")).status_code, 200)
                self.assertEqual((await api.get("/ready")).status_code, 503)
                self.assertEqual((await api.post("/predict/", files=upload())).status_code, 503)

    async def test_cors(self):
        self.assertEqual((await self.api.get("/ready")).status_code, 200)
        for origin in ("http://localhost:5173", "http://localhost:4173",
                       "http://localhost:3000", "http://127.0.0.1:5173"):
            response = await self.api.options("/predict/", headers={
                "Origin": origin, "Access-Control-Request-Method": "POST"
            })
            self.assertEqual(response.headers["access-control-allow-origin"], origin)
        with patch.dict(os.environ, ALLOWED_ORIGINS="https://demo.example/"):
            async with client_for(main.create_app()) as api:
                response = await api.get("/", headers={"Origin": "http://localhost:5173"})
                self.assertNotIn("access-control-allow-origin", response.headers)
                response = await api.get("/", headers={"Origin": "https://demo.example"})
                self.assertEqual(response.headers["access-control-allow-origin"], "https://demo.example")

    def test_production_configuration(self):
        settings = {"SAFEPATH_ENV": "production"}
        for value in ["", "*", "http://localhost:5173", "https://example.org/path"]:
            with self.assertRaises(ValueError):
                main.browser_origins(dict(settings, ALLOWED_ORIGINS=value))
        settings["ALLOWED_ORIGINS"] = "https://app.example.org/"
        self.assertEqual(main.browser_origins(settings), ["https://app.example.org"])

    async def test_private_responses(self):
        result = await self.api.post("/reports/status", json={"receipt": "invalid-example-code"})
        self.assertEqual(result.status_code, 422)
        self.assertNotIn("invalid-example-code", result.text)
        self.assertEqual(result.headers["cache-control"], "no-store")
        result = await self.api.post("/predict/", files=upload())
        self.assertEqual(result.headers["cache-control"], "no-store")
        self.assertEqual(result.headers["x-content-type-options"], "nosniff")

    async def test_origin_policy_before_processing(self):
        for route in ("/reports", "/predict/"):
            result = await self.api.post(route, headers={"Origin": "https://unlisted.example"})
            self.assertEqual(result.status_code, 403)
        self.provider.infer_async.assert_not_awaited()

    async def test_image_formats_and_empty_results(self):
        for fmt, mime in (("JPEG", "image/jpeg"), ("PNG", "image/png"), ("WEBP", "image/webp")):
            with self.subTest(fmt=fmt):
                response = await self.api.post("/predict/", files=upload(photo(fmt), mime))
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json(), {"image": {"width": 20, "height": 14}, "predictions": []})

    async def test_rejected_uploads_never_reach_provider(self):
        cases = [
            (upload(b""), 422),
            (upload(b"bad"), 422),
            (upload(photo()[:-20]), 422),
            (upload(photo("PNG")), 422),
            (upload(photo("GIF"), "image/gif"), 415),
            (upload(photo(size=(8193, 5))), 413),
            (upload(b"x" * (uploads.MAX_BYTES + 1)), 413),
            ({"other": upload()["file"]}, 422),
            ([("file", upload()["file"])] * 2, 400),
        ]
        for files, expected in cases:
            response = await self.api.post("/predict/", files=files)
            self.assertEqual(response.status_code, expected, response.text)
        with patch.object(uploads, "MAX_PIXELS", 200):
            response = await self.api.post("/predict/", files=upload())
            self.assertEqual(response.status_code, 413)
        self.provider.infer_async.assert_not_awaited()

    async def test_chunked_body_limit(self):
        async def chunks():
            yield b'--a\r\nContent-Disposition: form-data; name="file"; filename="x.jpg"\r\n\r\n'
            for _ in range(11):
                yield b"x" * (1024 * 1024)
            self.fail("The server should stop consuming the body at the limit.")

        response = await self.api.post("/predict/", content=chunks(), headers={
            "Content-Type": "multipart/form-data; boundary=a",
        })
        self.assertEqual(response.status_code, 413)
        self.provider.infer_async.assert_not_awaited()

    async def test_invalid_result_is_never_a_clean_road(self):
        cases = [
            None, {}, {"predictions": [], "error": "internal"},
            {"image": None, "predictions": []},
            {"image": {"width": 0, "height": 14}, "predictions": []},
        ]
        for bad in ({"x": 50}, {"width": -1}, {"class": "car"}, {"y": "7"},
                    {"confidence": 1.2}, {"confidence": True}, {"x": float("nan")}):
            cases.append({"predictions": [{**BOX, **bad}]})
        for data in cases:
            self.provider.infer_async.return_value = data
            response = await self.api.post("/predict/", files=upload())
            self.assertEqual(response.status_code, 502, data)

    async def test_provider_errors_are_sanitized(self):
        for upstream, expected in ((401, 503), (403, 503), (429, 429), (500, 502)):
            self.provider.infer_async.side_effect = HTTPCallErrorError("private", upstream, "private")
            with self.assertLogs(main.logger, "WARNING") as logs:
                response = await self.api.post("/predict/", files=upload())
            self.assertEqual(response.status_code, expected)
            self.assertNotIn("private", response.text + str(logs.output))

    async def test_timeout_releases_capacity(self):
        async def stall(*args, **kwargs):
            await asyncio.sleep(2)

        self.provider.infer_async.side_effect = stall
        with patch.object(main, "INFERENCE_TIMEOUT", 0.01):
            for _ in range(main.MAX_CONCURRENT + 1):
                response = await self.api.post("/predict/", files=upload())
                self.assertEqual(response.status_code, 504)

    async def test_same_name_uploads_and_capacity(self):
        release = asyncio.Event()
        started = asyncio.Event()
        seen = []

        async def block(encoded, model_id):
            with Image.open(BytesIO(base64.b64decode(encoded))) as image:
                seen.append(image.size)
            if len(seen) == 2:
                started.set()
            await release.wait()
            return {"predictions": []}

        self.provider.infer_async.side_effect = block
        tasks = [asyncio.create_task(self.api.post("/predict/", files=upload(photo(size=(w, 14)))))
                 for w in (20, 30)]
        try:
            await asyncio.wait_for(started.wait(), 3)
            self.assertEqual((await self.api.get("/")).status_code, 200)
            self.assertEqual((await self.api.post("/predict/", files=upload())).status_code, 429)
        finally:
            release.set()
            results = await asyncio.gather(*tasks)
        self.assertCountEqual(seen, [(20, 14), (30, 14)])
        self.assertEqual([r.json()["image"]["width"] for r in results], [20, 30])

    async def test_real_sdk_on_loopback(self):
        received = {}

        async def infer(request):
            received["auth"] = request.headers.get("Authorization")
            received["query"] = request.query_string
            with Image.open(BytesIO(base64.b64decode(await request.read()))) as image:
                received["size"] = image.size
                received["exif"] = dict(image.getexif())
            return web.json_response({
                "predictions": [{**BOX, "extra": "omit"}, {**BOX, "confidence": 0.449}],
                "image": {"width": 14, "height": 20}, "extra": "omit",
            })

        server = web.Application()
        server.router.add_post("/new-pothole-detection-q0t2r/2", infer)
        async with TestServer(server, host="127.0.0.1") as local:
            def local_client(api_url, api_key):
                self.assertEqual(api_url, "https://serverless.roboflow.com")
                self.assertEqual(api_key, "test-only")
                return InferenceHTTPClient(str(local.make_url("/")).rstrip("/"), api_key).select_api_v0()

            with patch.object(main, "InferenceHTTPClient", side_effect=local_client):
                app = main.create_app()
            exif = Image.Exif()
            exif[274] = 6
            exif[315] = "private"
            async with client_for(app) as api:
                response = await api.post("/predict/", files=upload(photo(exif=exif)))
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), {"image": {"width": 14, "height": 20}, "predictions": [BOX]})
        self.assertEqual(received["auth"], "Bearer test-only")
        self.assertNotIn("test-only", received["query"])
        self.assertEqual(received["size"], (14, 20))
        self.assertEqual(received["exif"], {})
