"""
MiniMax Backend — Video Generation
====================================
POST /v1/videos/generations — text-to-video & image-to-video
GET  /v1/videos/query/{task_id} — query video task status
"""

from __future__ import annotations

import time

from fastapi import APIRouter, HTTPException

from client import get_music_client, get_client
from database import save_resource
from models import VideoRequest

router = APIRouter(prefix="/v1/videos", tags=["video"])


@router.post("/generations")
async def generate_video(req: VideoRequest):
    if not req.prompt:
        raise HTTPException(status_code=400, detail="prompt 不能为空")

    c = get_music_client()
    first_frame = req.first_frame_image or req.firstFrameFileId
    if first_frame:
        result = await c.video.image_to_video(
            model=req.model, prompt=req.prompt, first_frame_image=first_frame,
        )
    else:
        result = await c.video.text_to_video(model=req.model, prompt=req.prompt)
    raw = result.raw if hasattr(result, 'raw') else result
    # 记录视频任务到资源表（方便后续在 Jobs 面板查询状态）
    task_id = str(raw.get("task_id", ""))
    if task_id and req.run_id:
        save_resource(
            source="video", filename=f"video_{task_id[:12]}",
            file_id=task_id, run_id=req.run_id,
            metadata={"task_id": task_id, "model": req.model, "prompt": req.prompt},
        )
    return raw


@router.get("/query/{task_id}")
async def query_video(task_id: str):
    c = get_client()
    result = await c.video.query(task_id)
    return result
