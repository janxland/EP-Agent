"""
MiniMax Backend — Music Generation
====================================
POST /v1/music/generations — synchronous music generation
POST /v1/music/generations/stream — SSE streaming music generation
POST /v1/music/lyrics — lyrics generation
POST /v1/music/cover-preprocess — music cover preprocessing
"""

from __future__ import annotations

import base64
import json
import time
from pathlib import Path
from typing import Any, Dict

import httpx
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse

from client import get_music_client
from config import MUSIC_OUTPUT_DIR, get_minimax_base, settings
from database import update_run_in_db, save_resource
from minimax_api import MiniMaxAPIError
from models import LyricsRequest, MusicRequest

router = APIRouter(prefix="/v1/music", tags=["music"])


# ── 同步生成 ────────────────────────────────────────────────────────
@router.post("/generations")
async def generate_music(req: MusicRequest):
    c = get_music_client()

    if not req.prompt and not req.lyrics and not req.lyrics_optimizer:
        raise HTTPException(status_code=400, detail="音乐生成需要提供 prompt 或 lyrics 至少一个参数")

    lyrics = req.lyrics
    if not lyrics and req.prompt and not req.instrumental:
        lyrics_resp = await c.music.lyrics_generation(mode="write_full_song", prompt=req.prompt)
        raw = lyrics_resp.raw if hasattr(lyrics_resp, 'raw') else lyrics_resp
        lyrics = raw.get("lyrics") or (raw.get("data") or {}).get("lyrics") or ""

    try:
        kwargs: Dict[str, Any] = {"model": req.model}
        if lyrics:
            kwargs["lyrics"] = lyrics
        if req.prompt:
            kwargs["prompt"] = req.prompt
        if req.duration:
            kwargs["duration"] = req.duration
        if req.lyrics_optimizer:
            kwargs["lyrics_optimizer"] = True
        if req.instrumental:
            kwargs["is_instrumental"] = True
        if req.reference_file_id:
            kwargs["reference_file_id"] = req.reference_file_id
        if req.audio_setting:
            kwargs["audio_setting"] = req.audio_setting
        if req.extra:
            kwargs.update(req.extra)

        result = await c.music.music_generation(**kwargs)
        raw = result.raw if hasattr(result, 'raw') else result

        data = raw.get("data") or {}
        audio_hex = data.get("audio", "")
        extra_info = raw.get("extra_info") or {}

        audio_filename = None
        audio_url = None

        if audio_hex:
            try:
                audio_bytes = bytes.fromhex(audio_hex)
                file_id = raw.get("trace_id", str(int(time.time() * 1000)))
                audio_filename = f"music_{file_id}.mp3"
                audio_path = MUSIC_OUTPUT_DIR / audio_filename
                audio_path.write_bytes(audio_bytes)
                audio_url = f"/v1/generated-music/{audio_filename}"
            except (ValueError, Exception):
                pass

        resp = {
            "audioUrl": audio_url,
            "lyrics": lyrics or "",
            "extra_info": extra_info,
            "model": req.model,
            "prompt": req.prompt,
            "trace_id": raw.get("trace_id", ""),
            "base_resp": raw.get("base_resp", {}),
        }

        # 后端直接写入 DB
        if req.run_id:
            status = "succeeded" if audio_url else "failed"
            result_json = json.dumps({
                "audioUrl": audio_url,
                "lyrics": lyrics or "",
                "trace_id": raw.get("trace_id", ""),
                "durationMs": extra_info.get("music_duration", 0) if isinstance(extra_info, dict) else 0,
                "model": req.model,
                "prompt": req.prompt,
            })
            update_run_in_db(req.run_id, status, completed_at=time.time() * 1000, result=result_json)

        # 记录生成的音乐文件到资源表
        if audio_filename and audio_url:
            save_resource(
                source="music",
                filename=audio_filename,
                local_path=str(MUSIC_OUTPUT_DIR / audio_filename),
                remote_url=audio_url,
                size=int(Path(MUSIC_OUTPUT_DIR / audio_filename).stat().st_size) if (MUSIC_OUTPUT_DIR / audio_filename).exists() else None,
                run_id=req.run_id,
                metadata={
                    "trace_id": raw.get("trace_id", ""),
                    "model": req.model,
                    "prompt": req.prompt,
                    "lyrics": lyrics or "",
                    "durationMs": extra_info.get("music_duration", 0) if isinstance(extra_info, dict) else 0,
                },
            )

        return resp

    except Exception as e:
        if req.run_id:
            update_run_in_db(req.run_id, "failed", completed_at=time.time() * 1000,
                             result=json.dumps({"error": str(e)}))
        raise HTTPException(status_code=500, detail=str(e))


# ── 流式生成 ────────────────────────────────────────────────────────
@router.post("/generations/stream")
async def generate_music_stream(req: MusicRequest):
    c = get_music_client()

    if not req.prompt and not req.lyrics and not req.lyrics_optimizer:
        raise HTTPException(status_code=400, detail="音乐生成需要提供 prompt 或 lyrics 至少一个参数")

    lyrics = req.lyrics

    payload: Dict[str, Any] = {"model": req.model, "stream": True}
    if lyrics:
        payload["lyrics"] = lyrics
    if req.prompt:
        payload["prompt"] = req.prompt
    if req.duration:
        payload["duration"] = req.duration
    if req.lyrics_optimizer:
        payload["lyrics_optimizer"] = True
    if req.instrumental:
        payload["is_instrumental"] = True
    if req.reference_file_id:
        payload["reference_file_id"] = req.reference_file_id
    if req.audio_setting:
        payload["audio_setting"] = req.audio_setting
    if req.extra:
        payload.update(req.extra)

    async def event_stream():
        nonlocal lyrics

        # ── 辅助：从 JSON 事件中提取音频 hex ──
        def _extract_audio_hex(event: dict) -> str:
            """尝试多种已知的 SSE 格式提取音频十六进制数据。"""
            # 1) MiniMax 标准: {"data": {"audio": "hex..."}}
            d = event.get("data")
            if isinstance(d, dict):
                v = d.get("audio") or ""
                if isinstance(v, str) and len(v) > 100:
                    return v

            # 2) OpenAI 兼容: {"type":"response.output_text.delta","delta":"hex..."}
            for key in ("delta", "text"):
                v = event.get(key) or ""
                if isinstance(v, str) and len(v) > 100:
                    return v

            # 3) 同上的嵌套路径
            if isinstance(d, dict):
                for key in ("delta", "text"):
                    v = d.get(key) or ""
                    if isinstance(v, str) and len(v) > 100:
                        return v

            # 4) 顶层 audio 字段
            v = event.get("audio") or ""
            if isinstance(v, str) and len(v) > 100:
                return v

            # 5) OpenAI output 格式: {"output":[{"content":[{"text":"hex..."}]}]}
            for item in (event.get("output") or []):
                if isinstance(item, dict) and item.get("type") == "message":
                    for content in (item.get("content") or []):
                        if isinstance(content, dict) and content.get("type") == "output_audio":
                            v = content.get("audio") or content.get("text") or ""
                            if isinstance(v, str) and len(v) > 100:
                                return v

            return ""

        run_id = req.run_id  # 后端接管状态：不依赖前端回调
        trace_id = ""
        extra_info: Dict[str, Any] = {}
        audio_accumulator = bytearray()
        file_id_str = str(int(time.time() * 1000))
        MIN_CHUNK_BYTES = 50 * 1024
        pending_buffer = bytearray()
        stream_error: str | None = None
        sse_event_types: list[str] = []  # 记录收到的 SSE event 类型，便于诊断

        def flush_pending():
            nonlocal pending_buffer
            if not pending_buffer:
                return
            chunk_bytes = bytes(pending_buffer)
            pending_buffer.clear()
            chunk_b64 = base64.b64encode(chunk_bytes).decode("utf-8")
            return f"data: {json.dumps({'type': 'chunk', 'audio': chunk_b64, 'is_final': False, 'chunk_size': len(chunk_bytes)})}\n\n"

        if not lyrics and req.prompt and not req.instrumental:
            yield f"data: {json.dumps({'type': 'status', 'message': '正在创作歌词…'})}\n\n"
            lyrics_resp = await c.music.lyrics_generation(mode="write_full_song", prompt=req.prompt)
            raw = lyrics_resp.raw if hasattr(lyrics_resp, 'raw') else lyrics_resp
            # 尝试多个路径提取歌词
            lyrics = (
                raw.get("lyrics")
                or (raw.get("data") or {}).get("lyrics")
                or (raw.get("output") or [{}])[0].get("content", [{}])[0].get("text", "")
                or ""
            ).strip()
            # 如果歌词提取为空，回退到让 MiniMax API 自动生成
            if not lyrics:
                payload["lyrics_optimizer"] = True
                print(f"[music_stream] 歌词生成结果为空，启用 lyrics_optimizer 回退")
            else:
                # ★★★ 关键修复：将自动生成的歌词写入 payload ★★★
                # payload 在 event_stream 外部已构建完毕（不含 lyrics），
                # 必须在此处同步更新，否则请求会不带 lyrics 字段发送到 MiniMax
                payload["lyrics"] = lyrics

        yield f"data: {json.dumps({'type': 'status', 'message': '正在生成音频…'})}\n\n"

        headers = {
            "Authorization": f"Bearer {settings.api_key}",
            "Content-Type": "application/json",
        }
        base = get_minimax_base()
        url = f"{base}/v1/music_generation"

        try:
            async with httpx.AsyncClient(timeout=300.0) as http:
                async with http.stream("POST", url, json=payload, headers=headers) as resp:
                    if resp.status_code != 200:
                        error_body = await resp.aread()
                        stream_error = f'MiniMax HTTP {resp.status_code}: {error_body.decode()[:200]}'
                        yield f"data: {json.dumps({'type': 'error', 'message': stream_error})}\n\n"
                        yield "data: [DONE]\n\n"
                        return

                    async for line in resp.aiter_lines():
                        line = line.strip()
                        if not line:
                            continue
                        # 尝试解析 SSE（data: 前缀）和 NDJSON（纯 JSON 行）
                        data_str = ""
                        if line.startswith("data: "):
                            data_str = line[6:]
                        elif line.startswith("data:"):
                            data_str = line[5:]
                        elif line == "[DONE]":
                            break
                        else:
                            # 尝试作为 NDJSON / 纯 JSON 行解析
                            data_str = line

                        if data_str == "[DONE]":
                            break
                        try:
                            obj = json.loads(data_str)
                        except json.JSONDecodeError:
                            continue

                        # 记录 SSE event type 用于诊断
                        event_type = obj.get("type") or obj.get("event") or ""
                        if event_type:
                            sse_event_types.append(event_type)

                        tid = obj.get("trace_id", "")
                        if tid:
                            trace_id = tid
                        extra_info = obj.get("extra_info") or extra_info or {}

                        # ── 全面搜索音频 hex 数据 ──
                        # 支持的 SSE 格式：
                        #   1) {"data": {"audio": "hex..."}}  — MiniMax 标准格式
                        #   2) {"data": {"audio": "hex..."}, "trace_id": "..."} — MiniMax 流式
                        #   3) {"type":"response.output_text.delta","delta":"hex..."} — OpenAI 兼容
                        #   4) {"type":"response.output_text.done","text":"hex..."} — OpenAI 最终事件
                        #   5) {"audio":"hex..."} — 顶层 audio
                        #   6) {"output":[{"content":[{"text":"hex..."}]}]} — OpenAI output 格式
                        audio_hex = _extract_audio_hex(obj)

                        # 调式日志：打印前 5 条原始行和解析后的事件
                        if not hasattr(event_stream, "_debug_count"):
                            event_stream._debug_count = 0
                        if event_stream._debug_count < 5:
                            print(f"[music_stream] SSE #{event_stream._debug_count} "
                                  f"type={obj.get('type','?')} "
                                  f"has_audio={bool(audio_hex)} "
                                  f"keys={list(obj.keys())}")
                            print(f"[music_stream]   raw[:{200}]: {line[:200]}")
                            print(f"[music_stream]   parsed: {json.dumps(obj, ensure_ascii=False)[:400]}")
                            event_stream._debug_count += 1

                        if audio_hex:
                            try:
                                chunk_bytes = bytes.fromhex(audio_hex)
                                audio_accumulator.extend(chunk_bytes)

                                if len(chunk_bytes) >= MIN_CHUNK_BYTES:
                                    if pending_buffer:
                                        event = flush_pending()
                                        if event:
                                            yield event
                                    chunk_b64 = base64.b64encode(chunk_bytes).decode("utf-8")
                                    yield f"data: {json.dumps({'type': 'chunk', 'audio': chunk_b64, 'is_final': False, 'chunk_size': len(chunk_bytes)})}\n\n"
                                else:
                                    pending_buffer.extend(chunk_bytes)
                            except ValueError:
                                pass
        except Exception as e:
            stream_error = str(e)
            yield f"data: {json.dumps({'type': 'error', 'message': stream_error})}\n\n"
        finally:
            if pending_buffer:
                event_data = flush_pending()
                if event_data:
                    yield event_data

            if audio_accumulator:
                audio_filename = f"music_{trace_id or file_id_str}.mp3"
                audio_path = MUSIC_OUTPUT_DIR / audio_filename
                audio_path.write_bytes(bytes(audio_accumulator))
                audio_url = f"/v1/generated-music/{audio_filename}"
                duration_ms = extra_info.get("music_duration", 0) if isinstance(extra_info, dict) else 0

                yield f"data: {json.dumps({
                    'type': 'done',
                    'audioUrl': audio_url,
                    'lyrics': lyrics or '',
                    'duration_ms': duration_ms,
                    'total_size': len(audio_accumulator),
                    'trace_id': trace_id,
                })}\n\n"
                # 后端直接写入 DB：前端即使断连，任务状态也不会 stuck
                run_result = json.dumps({
                    "audioUrl": audio_url,
                    "lyrics": lyrics or "",
                    "trace_id": trace_id,
                    "totalSize": len(audio_accumulator),
                    "durationMs": duration_ms,
                    "model": req.model,
                    "prompt": req.prompt,
                })
                update_run_in_db(run_id, "succeeded", completed_at=time.time() * 1000, result=run_result)
                # 记录流式生成的音乐文件到资源表
                save_resource(
                    source="music",
                    filename=audio_filename,
                    local_path=str(audio_path),
                    remote_url=audio_url,
                    size=len(audio_accumulator),
                    run_id=run_id,
                    metadata={
                        "trace_id": trace_id,
                        "model": req.model,
                        "prompt": req.prompt,
                        "lyrics": lyrics or "",
                        "durationMs": duration_ms,
                    },
                )
            else:
                # 收集诊断信息
                seen_types = list(dict.fromkeys(sse_event_types))  # 去重保序
                diag = f"未收到音频数据"
                if seen_types:
                    diag += f" (收到 SSE 事件类型: {', '.join(seen_types[:10])})"
                if lyrics:
                    diag += f" (歌词长度: {len(lyrics)})"
                else:
                    diag += f" (歌词为空)"
                yield f"data: {json.dumps({'type': 'error', 'message': diag})}\n\n"
                if run_id:
                    update_run_in_db(run_id, "failed", completed_at=time.time() * 1000,
                                     result=json.dumps({"error": diag, "sse_event_types": seen_types}))
            if run_id and stream_error:
                update_run_in_db(run_id, "failed", completed_at=time.time() * 1000,
                                 result=json.dumps({"error": stream_error}))
            yield "data: [DONE]\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive", "X-Accel-Buffering": "no"},
    )


# ── 歌词生成 ────────────────────────────────────────────────────────
@router.post("/lyrics")
async def generate_lyrics(req: LyricsRequest):
    c = get_music_client()
    result = await c.music.lyrics_generation(
        mode=req.mode, prompt=req.prompt, lyrics=req.lyrics, title=req.title,
    )
    return result.raw


# ── 翻唱预处理 ──────────────────────────────────────────────────────
@router.post("/cover-preprocess")
async def music_cover_preprocess(
    audio_url: str | None = Query(None),
    audio_base64: str | None = Query(None),
):
    c = get_music_client()
    if not audio_url and not audio_base64:
        raise HTTPException(status_code=400, detail="需要提供 audio_url 或 audio_base64 至少一个参数")
    result = await c.music.music_cover_preprocess(audio_url=audio_url, audio_base64=audio_base64)
    return result.raw
