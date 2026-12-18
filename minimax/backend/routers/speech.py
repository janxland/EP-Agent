"""
MiniMax Backend — Speech / TTS
================================
POST /v1/speech/synthesize — synchronous & SSE streaming TTS
POST /v1/speech/synthesize-stream/audio — raw audio/mpeg stream
POST /v1/speech/long-text — async long-text TTS
GET  /v1/speech/long-text/{task_id} — query long-text task
GET  /v1/speech/long-text/download/{file_id} — download long-text result
"""

from __future__ import annotations

import base64
import json
import time

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse, Response, StreamingResponse

from client import get_client
from database import update_run_in_db, save_resource
from models import TTSRequest
from minimax_api import MiniMaxAPIError

router = APIRouter(prefix="/v1/speech", tags=["speech"])


@router.post("/synthesize")
async def synthesize_speech(req: TTSRequest):
    c = get_client()
    voice_setting = {"voice_id": req.voice_id, "speed": req.speed}
    if req.volume is not None:
        voice_setting["volume"] = req.volume
    if req.pitch is not None:
        voice_setting["pitch"] = req.pitch

    audio_setting = {
        "sample_rate": req.sample_rate,
        "bitrate": req.bitrate,
        "format": req.format,
    }

    if req.stream:
        async def audio_stream():
            try:
                async for chunk in c.speech.t2a_stream(
                    model=req.model,
                    text=req.text,
                    voice_setting=voice_setting,
                    audio_setting=audio_setting,
                    subtitle_enable=req.subtitle_enable,
                ):
                    audio_b64 = base64.b64encode(chunk.audio).decode("utf-8")
                    payload = {
                        "audio": audio_b64,
                        "is_final": chunk.is_final,
                        "status": chunk.status,
                        "trace_id": chunk.trace_id,
                    }
                    yield f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"
                yield "data: [DONE]\n\n"
            except MiniMaxAPIError as e:
                yield f"data: {json.dumps({'error': str(e)}, ensure_ascii=False)}\n\n"

        return StreamingResponse(
            audio_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )
    else:
        try:
            result = await c.speech.t2a(
                model=req.model,
                text=req.text,
                voice_setting=voice_setting,
                audio_setting=audio_setting,
                subtitle_enable=req.subtitle_enable,
            )
        except MiniMaxAPIError as e:
            if req.run_id:
                update_run_in_db(req.run_id, "failed", completed_at=time.time() * 1000,
                                 result=json.dumps({"error": e.args[0] if e.args else str(e)}))
            raise HTTPException(status_code=400, detail=e.args[0])
        file_id = result.file_id
        if file_id:
            audio_data = await c.files.retrieve_content(file_id)
            content_type = f"audio/{req.format}" if req.format != "mp3" else "audio/mpeg"
        if req.run_id:
            update_run_in_db(req.run_id, "succeeded", completed_at=time.time() * 1000)
            # 记录生成的音频文件到资源表
            if file_id:
                save_resource(
                    source="speech", filename=f"speech_{file_id}.mp3",
                    file_id=file_id, run_id=req.run_id,
                )
            return Response(content=audio_data, media_type=content_type)
        if req.run_id:
            result_json = json.dumps({"summary": "speech generated"})
            update_run_in_db(req.run_id, "succeeded", completed_at=time.time() * 1000, result=result_json)
        return result.raw


@router.post("/synthesize-stream/audio")
async def synthesize_speech_audio_stream(req: TTSRequest):
    c = get_client()
    voice_setting = {"voice_id": req.voice_id, "speed": req.speed}
    audio_setting = {
        "sample_rate": req.sample_rate,
        "bitrate": req.bitrate,
        "format": req.format,
    }

    async def raw_audio_stream():
        try:
            async for chunk in c.speech.t2a_stream(
                model=req.model,
                text=req.text,
                voice_setting=voice_setting,
                audio_setting=audio_setting,
                subtitle_enable=req.subtitle_enable,
            ):
                yield chunk.audio
        except MiniMaxAPIError as e:
            yield b""

    return StreamingResponse(
        raw_audio_stream(),
        media_type="audio/mpeg",
        headers={
            "Cache-Control": "no-cache",
            "Content-Disposition": 'inline; filename="tts_stream.mp3"',
        },
    )


@router.post("/long-text")
async def create_long_text(req: TTSRequest):
    c = get_client()
    voice_setting = {"voice_id": req.voice_id, "speed": req.speed}
    audio_setting = {
        "sample_rate": req.sample_rate,
        "bitrate": req.bitrate,
        "format": req.format,
    }
    result = await c.speech.create_long_text(
        model=req.model,
        text=req.text,
        voice_setting=voice_setting,
        audio_setting=audio_setting,
    )
    return result.raw


@router.get("/long-text/{task_id}")
async def query_long_text(task_id: str):
    c = get_client()
    result = await c.speech.query_long_text(task_id)
    return result


@router.get("/long-text/download/{file_id}")
async def download_long_text(file_id: str):
    c = get_client()
    audio_data = await c.speech.download_long_text(file_id)
    return Response(content=audio_data, media_type="audio/mpeg")
