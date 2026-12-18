"""
MiniMax Backend — Database & Persistence
==========================================
SQLite connection management, schema init, and persistence API routers
for chat messages and runs (session-based generation records).
"""

from __future__ import annotations

import json
import os
import sqlite3
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from config import DB_DIR, DB_PATH, MUSIC_OUTPUT_DIR
from models import ChatMessageRequest, RunSaveRequest, RunUpdateRequest

# ── 数据库初始化 ────────────────────────────────────────────────────
DB_DIR.mkdir(exist_ok=True)


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db() -> None:
    conn = get_db()
    try:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS chat_messages (
                id TEXT PRIMARY KEY,
                role TEXT NOT NULL CHECK(role IN ('user','assistant')),
                content TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS runs (
                id TEXT PRIMARY KEY,
                capability TEXT NOT NULL,
                label TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'running'
                    CHECK(status IN ('running','succeeded','failed','cancelled')),
                started_at REAL NOT NULL,
                completed_at REAL,
                result TEXT
            );
            CREATE TABLE IF NOT EXISTS voice_versions (
                id TEXT PRIMARY KEY,
                voice_id TEXT NOT NULL,
                file_id TEXT NOT NULL,
                name TEXT NOT NULL DEFAULT '',
                tts_audio_url TEXT NOT NULL DEFAULT '',
                tts_text TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'draft'
                    CHECK(status IN ('draft','selected','discarded')),
                created_at REAL NOT NULL,
                updated_at REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS resources (
                id TEXT PRIMARY KEY,
                source TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'other',
                filename TEXT NOT NULL DEFAULT '',
                file_id TEXT,
                local_path TEXT,
                remote_url TEXT,
                mime_type TEXT,
                size INTEGER,
                run_id TEXT,
                metadata TEXT,
                created_at REAL NOT NULL,
                updated_at REAL NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS idx_resources_dedup
                ON resources(COALESCE(filename,''), COALESCE(file_id,''), COALESCE(local_path,''));
        """)
        # 向后兼容：老数据库可能没有 result 列
        try:
            conn.execute("ALTER TABLE runs ADD COLUMN result TEXT")
            conn.commit()
        except Exception:
            pass
        # 向后兼容：老数据库可能没有 voice_versions 表（安全创建）
        try:
            conn.execute("SELECT 1 FROM voice_versions LIMIT 1")
        except Exception:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS voice_versions (
                    id TEXT PRIMARY KEY,
                    voice_id TEXT NOT NULL,
                    file_id TEXT NOT NULL,
                    name TEXT NOT NULL DEFAULT '',
                    tts_audio_url TEXT NOT NULL DEFAULT '',
                    tts_text TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'draft'
                        CHECK(status IN ('draft','selected','discarded')),
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL
                );
            """)
            conn.commit()
    finally:
        conn.close()


# ── Router ──────────────────────────────────────────────────────────
router = APIRouter(prefix="/api", tags=["persistence"])


# ………… 聊天消息 ……………………………………………………………………
@router.get("/chat/messages")
async def list_messages():
    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT id, role, content, created_at FROM chat_messages ORDER BY created_at ASC"
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("/chat/messages")
async def save_message(msg: ChatMessageRequest):
    conn = get_db()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO chat_messages (id, role, content, created_at) VALUES (?, ?, ?, ?)",
            (msg.id, msg.role, msg.content, msg.created_at or datetime.now(timezone.utc).isoformat()),
        )
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@router.delete("/chat/messages")
async def clear_messages():
    conn = get_db()
    try:
        conn.execute("DELETE FROM chat_messages")
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


# ………… 运行记录（Runs）……………………………………………………………
@router.get("/runs")
async def list_runs():
    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT id, capability, label, status, started_at, completed_at, result FROM runs ORDER BY started_at DESC"
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("/runs")
async def save_run(run: RunSaveRequest):
    conn = get_db()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO runs (id, capability, label, status, started_at, completed_at, result) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (run.id, run.capability, run.label, run.status, run.started_at, run.completed_at, run.result),
        )
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


# ………… 工具函数（供 routers 内部调用）………………………………………………


def update_run_in_db(run_id: str, status: str, completed_at: float | None = None, result: str | None = None) -> None:
    """跨模块可调用的 DB 写入函数，后端在 API 完成后直接更新 runs 表。
    前端会话丢失后，任务状态仍能正确流转，不会永久 stuck 在 running。
    """
    if not run_id:
        return
    conn = get_db()
    try:
        stmts = ["status = ?"]
        params = [status]
        if completed_at is not None:
            stmts.append("completed_at = ?")
            params.append(completed_at)
        if result is not None:
            stmts.append("result = ?")
            params.append(result)
        params.append(run_id)
        conn.execute(f"UPDATE runs SET {', '.join(stmts)} WHERE id = ?", params)
        conn.commit()
    finally:
        conn.close()


@router.put("/runs/{run_id}")
async def update_run(run_id: str, body: RunUpdateRequest):
    conn = get_db()
    try:
        stmts: list[str] = []
        params: list = []
        if body.status is not None:
            stmts.append("status = ?")
            params.append(body.status)
        if body.completed_at is not None:
            stmts.append("completed_at = ?")
            params.append(body.completed_at)
        if body.result is not None:
            stmts.append("result = ?")
            params.append(body.result)
        if not stmts:
            return {"ok": False, "error": "没有需要更新的字段"}
        params.append(run_id)
        conn.execute(f"UPDATE runs SET {', '.join(stmts)} WHERE id = ?", params)
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@router.delete("/runs")
async def clear_runs():
    conn = get_db()
    try:
        conn.execute("DELETE FROM runs")
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


# ── Pydantic ──────────────────────────────────────────────────────
class VoiceVersionCreate(BaseModel):
    id: str
    voice_id: str
    file_id: str
    name: str = ""
    created_at: float = 0.0


class VoiceVersionUpdate(BaseModel):
    name: str | None = None
    tts_audio_url: str | None = None
    tts_text: str | None = None
    status: str | None = None


# ………… 音色版本管理（Voice Versions）…………………………………
@router.get("/voice/versions")
async def list_voice_versions():
    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT id, voice_id, file_id, name, tts_audio_url, tts_text, status, created_at, updated_at "
            "FROM voice_versions ORDER BY created_at DESC"
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.get("/voice/versions/selected")
async def get_selected_voice_version():
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT id, voice_id, file_id, name, tts_audio_url, tts_text, status, created_at, updated_at "
            "FROM voice_versions WHERE status = 'selected' LIMIT 1"
        ).fetchone()
        if row is None:
            return None
        return dict(row)
    finally:
        conn.close()


@router.post("/voice/versions")
async def create_voice_version(body: VoiceVersionCreate):
    conn = get_db()
    try:
        now = body.created_at or __import__("time").time()
        conn.execute(
            "INSERT INTO voice_versions (id, voice_id, file_id, name, status, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, 'draft', ?, ?)",
            (body.id, body.voice_id, body.file_id, body.name, now, now),
        )
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@router.put("/voice/versions/{version_id}")
async def update_voice_version(version_id: str, body: VoiceVersionUpdate):
    conn = get_db()
    try:
        now = __import__("time").time()
        stmts: list[str] = ["updated_at = ?"]
        params: list = [now]
        if body.name is not None:
            stmts.append("name = ?")
            params.append(body.name)
        if body.tts_audio_url is not None:
            stmts.append("tts_audio_url = ?")
            params.append(body.tts_audio_url)
        if body.tts_text is not None:
            stmts.append("tts_text = ?")
            params.append(body.tts_text)
        if body.status is not None:
            if body.status not in ("draft", "selected", "discarded"):
                return {"ok": False, "error": f"无效状态: {body.status}"}
            # 如果选中此版本，先把其他所有版本设为 discarded
            if body.status == "selected":
                conn.execute("UPDATE voice_versions SET status = 'discarded', updated_at = ? WHERE status = 'selected'", (now,))
            stmts.append("status = ?")
            params.append(body.status)
        params.append(version_id)
        conn.execute(f"UPDATE voice_versions SET {', '.join(stmts)} WHERE id = ?", params)
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@router.delete("/voice/versions/{version_id}")
async def delete_voice_version(version_id: str):
    conn = get_db()
    try:
        conn.execute("DELETE FROM voice_versions WHERE id = ?", (version_id,))
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


# ………… 资源管理（Resources）……………………………………………………

SOURCE_LABELS: dict[str, str] = {
    "upload": "上传文件",
    "music": "音乐生成",
    "speech": "语音合成",
    "video": "视频生成",
    "image": "图片生成",
    "voice_clone": "音色克隆",
    "tts": "TTS 音频",
}

CATEGORY_LABELS: dict[str, str] = {
    "audio": "音频",
    "video": "视频",
    "image": "图片",
    "document": "文档",
    "other": "其他",
}

# 文件扩展名 → category 映射
_EXT_CATEGORY: dict[str, str] = {
    ".mp3": "audio", ".wav": "audio", ".m4a": "audio", ".flac": "audio", ".ogg": "audio", ".aac": "audio",
    ".mp4": "video", ".mov": "video", ".avi": "video", ".webm": "video",
    ".jpg": "image", ".jpeg": "image", ".png": "image", ".gif": "image", ".webp": "image",
    ".pdf": "document", ".docx": "document", ".txt": "document", ".jsonl": "document",
}

# 扩展名 → MIME 映射
_EXT_MIME: dict[str, str] = {
    ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".flac": "audio/flac",
    ".mp4": "video/mp4", ".mov": "video/quicktime",
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
    ".pdf": "application/pdf", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".txt": "text/plain", ".jsonl": "application/jsonl",
}


def _classify_file(filename: str) -> tuple[str, str]:
    """根据文件名返回 (category, mime_type)"""
    ext = Path(filename).suffix.lower()
    return _EXT_CATEGORY.get(ext, "other"), _EXT_MIME.get(ext, "application/octet-stream")


def save_resource(
    source: str, filename: str, *,
    file_id: str | None = None,
    local_path: str | None = None,
    remote_url: str | None = None,
    size: int | None = None,
    run_id: str | None = None,
    metadata: dict | None = None,
    created_at: float | None = None,
) -> dict:
    """保存一条资源记录到 resources 表，返回该记录 dict。"""
    now = created_at or time.time()
    category, mime_type = _classify_file(filename)
    rid = str(uuid.uuid4())
    conn = get_db()
    try:
        conn.execute(
            "INSERT OR IGNORE INTO resources "
            "(id, source, category, filename, file_id, local_path, remote_url, mime_type, size, run_id, metadata, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (rid, source, category, filename, file_id, local_path, remote_url, mime_type, size, run_id,
             json.dumps(metadata) if metadata else None, now, now),
        )
        conn.commit()
        return dict(conn.execute("SELECT * FROM resources WHERE id = ?", (rid,)).fetchone())
    finally:
        conn.close()


@router.get("/resources")
async def list_resources(
    source: str | None = Query(None),
    category: str | None = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    """列出资源，支持按 source / category 筛选。"""
    conn = get_db()
    try:
        where = []
        params: list = []
        if source:
            where.append("source = ?")
            params.append(source)
        if category:
            where.append("category = ?")
            params.append(category)
        clause = ("WHERE " + " AND ".join(where)) if where else ""
        total = conn.execute(f"SELECT COUNT(*) FROM resources {clause}", params).fetchone()[0]
        rows = conn.execute(
            f"SELECT * FROM resources {clause} ORDER BY created_at DESC LIMIT ? OFFSET ?",
            [*params, limit, offset],
        ).fetchall()
        return {"items": [dict(r) for r in rows], "total": total}
    finally:
        conn.close()


@router.delete("/resources/{rid}")
async def delete_resource(rid: str):
    conn = get_db()
    try:
        conn.execute("DELETE FROM resources WHERE id = ?", (rid,))
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()




# ………… 工具函数：从 runs 记录自动落盘 resources ……………………………


def save_resource_from_run(
    run_id: str, capability: str, result: dict, started_at: float,
) -> None:
    """根据 runs 表的记录自动落盘 resources。由 speech/video/image/music 路由在生成后调用。"""
    audio_url = result.get("audioUrl", "")
    trace_id = result.get("trace_id", "")

    # 音乐 / 语音：本地或远程音频文件
    if audio_url and capability == "music":
        fname = os.path.basename(audio_url.rstrip("/"))
        if fname:
            fpath = str(MUSIC_OUTPUT_DIR / fname) if MUSIC_OUTPUT_DIR.exists() else None
            fsize = Path(fpath).stat().st_size if fpath and Path(fpath).exists() else None
            save_resource(
                source="music", filename=fname,
                local_path=fpath, remote_url=audio_url, size=fsize,
                run_id=run_id,
                metadata={
                    "trace_id": trace_id,
                    "lyrics": result.get("lyrics"),
                    "durationMs": result.get("durationMs"),
                    "model": result.get("model"),
                    "prompt": result.get("prompt"),
                },
                created_at=started_at,
            )

    # 视频
    video_url = result.get("videoUrl", "")
    if video_url and capability == "video":
        fname = os.path.basename(video_url.rstrip("/")) or f"video_{run_id[:8]}"
        save_resource(
            source="video", filename=fname, remote_url=video_url,
            run_id=run_id, metadata={"prompt": result.get("prompt")},
            created_at=started_at,
        )

    # 图片
    image_url = result.get("imageUrl", "")
    if image_url and capability == "image":
        fname = os.path.basename(image_url.rstrip("/")) or f"image_{run_id[:8]}"
        save_resource(
            source="image", filename=fname, remote_url=image_url,
            run_id=run_id, metadata={"prompt": result.get("prompt")},
            created_at=started_at,
        )

    # 语音（同步 TTS / 长文本 TTS）
    for key in ("audioUrl",):
        url = result.get(key, "")
        if url and capability == "speech":
            fname = os.path.basename(url.rstrip("/")) or f"speech_{run_id[:8]}"
            save_resource(
                source="speech", filename=fname, remote_url=url,
                run_id=run_id, created_at=started_at,
            )
