"""Bounded multipart parsing shared by detection and report submission."""

import asyncio
from contextlib import asynccontextmanager
from io import BytesIO

from fastapi import HTTPException, Request
from PIL import Image, ImageOps
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

MAX_BYTES = 10 * 1024 * 1024
MAX_BODY = MAX_BYTES + 64 * 1024  # Multipart headers and boundary
MAX_PIXELS = 16_000_000
FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}

def prepare_image(file: UploadFile) -> tuple[bytes, tuple[int, int]]:
    """Decode the actual pixels and encode a fresh JPEG without camera metadata."""
    image_format = FORMATS.get(file.content_type or "")
    if not image_format:
        raise HTTPException(415, "Choose a JPEG, PNG or WebP photo.")
    if file.size is None or file.size > MAX_BYTES:
        raise HTTPException(413, "Upload a photo of at most 10 MiB.")
    try:
        with Image.open(file.file, formats=[image_format]) as image:
            if image.width * image.height > MAX_PIXELS or max(image.size) > 8192:
                raise HTTPException(413, "Photo dimensions are too large.")
            if getattr(image, "is_animated", False):
                raise HTTPException(422, "Choose a single still photo.")
            image.load()
            ImageOps.exif_transpose(image, in_place=True)
            image.thumbnail((2560, 2560))
            if image.has_transparency_data:
                rgba = image.convert("RGBA")
                rgb = Image.new("RGB", image.size, "white")
                rgb.paste(rgba, mask=rgba.getchannel("A"))
            else:
                rgb = image.convert("RGB")
            rgb.info.clear()
            output = BytesIO()
            rgb.save(output, "JPEG", quality=94)
            return output.getvalue(), rgb.size
    except Image.DecompressionBombError:
        raise HTTPException(413, "Photo dimensions are too large.") from None
    except (OSError, SyntaxError, ValueError, OverflowError):
        raise HTTPException(422, "Unreadable photo or incorrect image type.") from None


@asynccontextmanager
async def upload_form(request: Request, fields: int = 0):
    if request.headers.get("content-type", "").split(";")[0].lower() != "multipart/form-data":
        raise HTTPException(415, "Use multipart/form-data.")

    async def limited_body():
        # Count streamed bytes too, even if there is no Content-Length header.
        total = 0
        async for chunk in request.stream():
            total += len(chunk)
            if total > MAX_BODY:
                raise HTTPException(413, "Upload a photo of at most 10 MiB.")
            yield chunk

    parser = MultiPartParser(request.headers, limited_body(), max_files=1, max_fields=fields, max_part_size=8192)
    try:
        async with asyncio.timeout(15):
            form = await parser.parse()
    except TimeoutError:
        raise HTTPException(408, "Upload timed out.") from None
    except MultiPartException:
        raise HTTPException(400, "Invalid form. Send at most one photo.") from None
    try:
        yield form
    finally:
        await form.close()
