"""
MiniMax Backend — Image Generation
====================================
POST /v1/images/generations — text-to-image & image-to-image
"""

from __future__ import annotations

import time
from typing import Any, Dict

from fastapi import APIRouter, HTTPException

from client import get_client
from database import save_resource
from models import ImageRequest

router = APIRouter(prefix="/v1/images", tags=["image"])


@router.post("/generations")
async def generate_image(req: ImageRequest):
    if not req.prompt:
        raise HTTPException(status_code=400, detail="prompt 不能为空")

    c = get_client()
    subject_ref = req.subject_reference or req.subjectReferenceFileId
    aspect = req.aspect_ratio or req.aspectRatio

    if subject_ref:
        result = await c.image.image_to_image(
            model=req.model,
            prompt=req.prompt,
            subject_reference=subject_ref,
            aspect_ratio=aspect,
            **(req.extra or {}),
        )
    else:
        kwargs: Dict[str, Any] = {"model": req.model, "prompt": req.prompt}
        if aspect:
            kwargs["aspect_ratio"] = aspect
        if req.extra:
            kwargs.update(req.extra)
        result = await c.image.text_to_image(**kwargs)
    raw = result.raw if hasattr(result, 'raw') else result
    # 记录生成的图片到资源表
    if req.run_id:
        image_url = ""
        # MiniMax 图片响应中可能有多个图片 URL
        data = raw.get("data") or []
        if isinstance(data, list) and len(data) > 0:
            image_url = data[0].get("image_url", "") or data[0].get("url", "")
        elif isinstance(data, dict):
            image_url = data.get("image_url", "") or data.get("url", "")
        if image_url:
            save_resource(
                source="image", filename=f"image_{time.time():.0f}.png",
                remote_url=image_url, run_id=req.run_id,
                metadata={"model": req.model, "prompt": req.prompt},
            )
    return raw
