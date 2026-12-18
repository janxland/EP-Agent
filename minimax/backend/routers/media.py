"""
MiniMax Backend — Media Cache
================================
GET /v1/media/{file_id} — retrieve media file with local disk cache
"""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse, Response

from client import get_client
from config import MEDIA_CACHE

router = APIRouter(prefix="/v1/media", tags=["media"])


@router.get("/{file_id}")
async def get_media(file_id: str):
    c = get_client()
    cached = MEDIA_CACHE / file_id
    if cached.exists():
        return FileResponse(str(cached))

    content = await c.files.retrieve_content(file_id)
    cached.write_bytes(content)

    try:
        meta = await c.files.retrieve(file_id)
        file_info = meta.get("file", {}) if isinstance(meta.get("file"), dict) else {}
        filename = file_info.get("filename", "")
    except Exception:
        filename = ""

    ext = Path(filename).suffix.lower() if filename else ""
    media_types = {
        ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
        ".gif": "image/gif", ".webp": "image/webp",
        ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4",
        ".mp4": "video/mp4",
    }
    content_type = media_types.get(ext, "application/octet-stream")
    return Response(content=content, media_type=content_type)
