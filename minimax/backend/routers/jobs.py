"""
MiniMax Backend — Jobs / Task Query
=====================================
GET /v1/jobs — list job types
GET /v1/jobs/{task_id} — generic task query (try video → long-text TTS)
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from client import get_client

router = APIRouter(prefix="/v1/jobs", tags=["jobs"])


@router.get("")
async def list_jobs():
    return {
        "items": [],
        "message": "MiniMax API 不支持批量查询所有异步任务。请使用下方输入框按 task_id 查询单个任务（视频 / 长文本语音）。"
    }


@router.get("/{task_id}")
async def get_job(task_id: str):
    c = get_client()
    try:
        return await c.video.query(task_id)
    except Exception:
        try:
            return await c.speech.query_long_text(task_id)
        except Exception as e:
            raise HTTPException(status_code=404, detail=f"Task {task_id} not found: {e}")
