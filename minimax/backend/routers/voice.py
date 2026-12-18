"""
MiniMax Backend — Voice Clone
===============================
GET  /v1/voices — list voices
POST /v1/voices/design — design voice
POST /v1/voice-clones — create voice clone
DELETE /v1/voice-clones/{voice_id} — delete voice clone
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from client import get_client
from minimax_api import MiniMaxAPIError
from models import VoiceCloneRequest, VoiceDesignRequest

router = APIRouter(tags=["voice"])


@router.get("/v1/voices")
async def list_voices(voice_type: str = Query("all")):
    c = get_client()
    result = await c.voice.list_voices(voice_type)
    return result


@router.post("/v1/voices/design")
async def design_voice(req: VoiceDesignRequest):
    c = get_client()
    result = await c.voice.voice_design(
        prompt=req.prompt,
        preview_text=req.preview_text,
        voice_id=req.voice_id,
    )
    return result.raw


@router.post("/v1/voice-clones")
async def create_voice_clone(req: VoiceCloneRequest):
    c = get_client()
    result = await c.voice.voice_clone(
        file_id=req.file_id,
        voice_id=req.voice_id,
        clone_prompt=req.clone_prompt,
    )
    return result.raw


@router.delete("/v1/voice-clones/{voice_id}")
async def delete_voice_clone(voice_id: str):
    c = get_client()
    result = await c.request("POST", "/files/delete", json={"file_id": voice_id, "purpose": "voice_clone"})
    return result
