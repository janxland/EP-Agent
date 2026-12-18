"""
MiniMax Backend — File Management
===================================
POST /v1/files/upload      — upload a file
GET  /v1/files             — list files
GET  /v1/files/{file_id}   — get file metadata
GET  /v1/files/{file_id}/content — download file content
DELETE /v1/files/{file_id} — delete a file
"""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response

from client import get_client
from database import save_resource
from minimax_api import MiniMaxAPIError

router = APIRouter(prefix="/v1/files", tags=["files"])


@router.post("/upload")
async def upload_file(file: UploadFile = File(...), purpose: str = Form("retrieval")):
    c = get_client()
    temp_path = Path(f"/tmp/minimax_upload_{file.filename}")
    content = await file.read()
    temp_path.write_bytes(content)
    try:
        result = await c.files.upload(str(temp_path), purpose=purpose)
        raw = result.raw
        file_info = raw.get("file") or raw.get("data", {}).get("file") or raw
        file_id = str(file_info.get("file_id", ""))
        filename = file_info.get("filename", file.filename or "")
        fsize = file_info.get("bytes") or len(content)
        # 记录到本地资源表
        save_resource(
            source="upload",
            filename=filename,
            file_id=file_id,
            size=fsize,
            metadata={"purpose": purpose},
        )
        return {
            "id": file_id,
            "filename": filename,
            "purpose": file_info.get("purpose", purpose),
            "bytes": fsize,
            "createdAt": file_info.get("created_at"),
        }
    except MiniMaxAPIError:
        temp_path.unlink(missing_ok=True)
        raise
    finally:
        temp_path.unlink(missing_ok=True)


@router.get("")
async def list_files(purpose: str = Query("retrieval")):
    c = get_client()
    result = await c.files.list(purpose=purpose)
    raw_files = result.get("files") or []
    return {
        "items": [
            {
                "id": f.get("file_id", ""),
                "filename": f.get("filename", ""),
                "purpose": f.get("purpose", purpose),
                "bytes": f.get("bytes"),
                "createdAt": f.get("created_at"),
                "url": f.get("download_url"),
            }
            for f in raw_files
        ]
    }


@router.get("/{file_id}")
async def get_file(file_id: str):
    c = get_client()
    result = await c.files.retrieve(file_id)
    return result


@router.get("/{file_id}/content")
async def get_file_content(file_id: str):
    c = get_client()
    content = await c.files.retrieve_content(file_id)
    try:
        meta = await c.files.retrieve(file_id)
        file_info = meta.get("file", {}) if isinstance(meta.get("file"), dict) else {}
        filename = file_info.get("filename", f"{file_id}")
    except Exception:
        filename = f"{file_id}"
    return Response(
        content=content,
        media_type="application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.delete("/{file_id}")
async def delete_file(file_id: str, purpose: str = Query("retrieval")):
    c = get_client()
    result = await c.files.delete(file_id, purpose=purpose)
    return result
