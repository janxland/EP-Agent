"""
MiniMax Backend — Text Chat (SSE)
===================================
POST /v1/text/chat — synchronous & SSE streaming chat completions.
"""

from __future__ import annotations

import json

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from client import get_client
from models import ChatRequest
from minimax_api import MiniMaxAPIError

router = APIRouter(prefix="/v1/text", tags=["text"])


@router.post("/chat")
async def chat_completions(req: ChatRequest):
    c = get_client()
    if req.stream:
        async def event_stream():
            try:
                async for chunk in c.text.chat_completions_stream(
                    model=req.model,
                    messages=req.messages,
                    temperature=req.temperature,
                    top_p=req.top_p,
                    max_tokens=req.max_tokens,
                ):
                    yield f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n"
                yield "data: [DONE]\n\n"
            except MiniMaxAPIError as e:
                yield f"data: {json.dumps({'error': str(e)}, ensure_ascii=False)}\n\n"

        return StreamingResponse(
            event_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )
    else:
        result = await c.text.chat_completions(
            model=req.model,
            messages=req.messages,
            temperature=req.temperature,
            top_p=req.top_p,
            max_tokens=req.max_tokens,
        )
        return result
