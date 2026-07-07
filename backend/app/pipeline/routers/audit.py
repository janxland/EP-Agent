"""
审计与重播 API（Audit & Replay）
"""
from __future__ import annotations
import asyncio
import json as _json
import datetime

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse, JSONResponse

from app.pipeline import db as _db

router = APIRouter()


@router.get("/sessions/{session_id}/traces")
async def list_session_traces(session_id: str, limit: int = 20, offset: int = 0):
    try:
        return {"ok": True, "traces": _db.get_traces_by_session(session_id, limit=min(limit, 50), offset=offset)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/traces/{trace_id}")
async def get_trace_detail(trace_id: str):
    try:
        trace = _db.get_trace(trace_id)
        if not trace:
            raise HTTPException(404, f"trace not found: {trace_id}")
        return {"ok": True, "trace": trace, "spans": _db.get_spans_by_trace(trace_id)}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/traces/{trace_id}/spans")
async def list_trace_spans(trace_id: str):
    try:
        return {"ok": True, "spans": _db.get_spans_by_trace(trace_id)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/traces/search")
async def search_traces(session_id: str = "", domain: str = "", status: str = "",
                        keyword: str = "", limit: int = 50, offset: int = 0):
    try:
        traces = _db.search_traces(session_id=session_id, domain=domain, status=status,
                                   keyword=keyword, limit=min(limit, 100), offset=offset)
        return {"ok": True, "traces": traces, "total": len(traces)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/sessions/{session_id}/traces/stats")
async def get_session_trace_stats(session_id: str):
    try:
        return {"ok": True, "stats": _db.get_trace_stats(session_id=session_id)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.delete("/sessions/{session_id}/traces")
async def delete_session_traces(session_id: str):
    try:
        return {"ok": True, "deleted": _db.delete_traces_by_session(session_id)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/traces/{trace_id}/fixtures")
async def list_trace_fixtures(trace_id: str):
    try:
        return {"ok": True, "fixtures": _db.get_fixtures_by_trace(trace_id)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/traces/{trace_id}/replays")
async def list_trace_replays(trace_id: str, limit: int = 10):
    try:
        return {"ok": True, "replays": _db.get_replays_by_source_trace(trace_id, limit=limit)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.post("/traces/{trace_id}/replay")
async def replay_trace(trace_id: str, mode: str = "fixture"):
    if mode not in ("fixture", "live"):
        raise HTTPException(400, "mode 必须为 fixture 或 live")
    try:
        from app.agentcore.replay_engine import ReplayEngine
        result = await ReplayEngine().replay(source_trace_id=trace_id, mode=mode)
        if result.get("error"):
            raise HTTPException(500, result["error"])
        return {"ok": True, **result}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))


@router.post("/traces/{trace_id}/replay/stream")
async def replay_trace_stream(trace_id: str, mode: str = "fixture"):
    if mode not in ("fixture", "live"):
        raise HTTPException(400, "mode 必须为 fixture 或 live")

    async def event_generator():
        queue: asyncio.Queue = asyncio.Queue()

        async def publish(evt_type: str, payload: dict):
            await queue.put((evt_type, payload))

        from app.agentcore.replay_engine import ReplayEngine
        engine = ReplayEngine()

        async def run_replay():
            try:
                result = await engine.replay(source_trace_id=trace_id, mode=mode, publish=publish)
                await queue.put(("replay.done", result))
            except Exception as exc:
                await queue.put(("replay.error", {"error": str(exc)}))
            finally:
                await queue.put(("__done__", {}))

        task = asyncio.create_task(run_replay())
        try:
            while True:
                try:
                    evt_type, payload = await asyncio.wait_for(queue.get(), timeout=120.0)
                except asyncio.TimeoutError:
                    yield 'data: {"type": "replay.error", "error": "重播超时"}\n\n'
                    break
                if evt_type == "__done__":
                    yield 'data: {"type": "done"}\n\n'
                    break
                elif evt_type == "replay.done":
                    yield f"data: {_json.dumps({'type': 'replay.done', 'result': {'ok': True, **payload}}, ensure_ascii=False)}\n\n"
                elif evt_type == "replay.error":
                    yield f"data: {_json.dumps({'type': 'replay.error', **payload}, ensure_ascii=False)}\n\n"
                elif evt_type in ("pipeline.step", "replay.step"):
                    p = {**payload, "type": "replay.step"}
                    yield f"data: {_json.dumps(p, ensure_ascii=False)}\n\n"
        finally:
            if not task.done():
                task.cancel()
                try: await task
                except (asyncio.CancelledError, Exception): pass

    return StreamingResponse(event_generator(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/traces/{trace_id}/export")
async def export_trace_json(trace_id: str):
    """
    一键导出完整 trace 审计链路 JSON。
    包含：trace 元数据 + 所有 spans（工具调用/模型推理）+ replay fixtures。
    返回 application/json 附件，文件名：trace_{trace_id[:8]}_{timestamp}.json
    """
    try:
        trace = _db.get_trace(trace_id)
        if not trace:
            raise HTTPException(404, f"trace not found: {trace_id}")
        spans    = _db.get_spans_by_trace(trace_id)
        fixtures = _db.get_fixtures_by_trace(trace_id)

        export_data = {
            "export_version": "1.0",
            "exported_at": datetime.datetime.utcnow().isoformat() + "Z",
            "trace": trace,
            "spans": spans,
            "fixtures": fixtures,
            # 工具调用摘要（方便快速定位问题）
            "tool_call_summary": [
                {
                    "round_idx":   s.get("round_idx"),
                    "tool_name":   s.get("tool_name"),
                    "status":      s.get("status"),
                    "duration_ms": s.get("duration_ms"),
                    "args_preview": (s.get("tool_args") or "")[:200],
                    "result_preview": s.get("tool_result_preview") or "",
                    "error_msg":   s.get("error_msg") or "",
                }
                for s in spans
                if s.get("span_kind") == "tool"
            ],
        }

        ts = datetime.datetime.utcnow().strftime("%Y%m%d_%H%M%S")
        filename = f"trace_{trace_id[:8]}_{ts}.json"
        content  = _json.dumps(export_data, ensure_ascii=False, indent=2)

        return JSONResponse(
            content=export_data,
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
                "X-Trace-Id": trace_id,
            },
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/sessions/{session_id}/traces/export")
async def export_session_traces_json(session_id: str, limit: int = 10):
    """
    导出 session 最近 N 条 trace 的完整审计链路 JSON（默认最近10条）。
    方便批量分析整个会话的工具调用链路。
    """
    try:
        traces = _db.get_traces_by_session(session_id, limit=min(limit, 20), offset=0)
        result = []
        for trace in traces:
            tid   = trace.get("trace_id", "")
            spans = _db.get_spans_by_trace(tid) if tid else []
            result.append({
                "trace": trace,
                "spans": spans,
                "tool_call_summary": [
                    {
                        "round_idx":     s.get("round_idx"),
                        "tool_name":     s.get("tool_name"),
                        "status":        s.get("status"),
                        "duration_ms":   s.get("duration_ms"),
                        "args_preview":  (s.get("tool_args") or "")[:200],
                        "result_preview": s.get("tool_result_preview") or "",
                        "error_msg":     s.get("error_msg") or "",
                    }
                    for s in spans
                    if s.get("span_kind") == "tool"
                ],
            })

        ts = datetime.datetime.utcnow().strftime("%Y%m%d_%H%M%S")
        filename = f"session_{session_id[:8]}_traces_{ts}.json"

        return JSONResponse(
            content={
                "export_version": "1.0",
                "exported_at": datetime.datetime.utcnow().isoformat() + "Z",
                "session_id": session_id,
                "trace_count": len(result),
                "traces": result,
            },
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))
