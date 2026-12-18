"""
MiniMax Backend — Admin / Misc
================================
POST /v1/request — generic MiniMax API passthrough
GET  /api/models — available models list
GET  /          — homepage dashboard (HTML)
"""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import HTMLResponse

from client import get_client
from minimax_api import MiniMaxAPIError
from models import GenericRequest

router = APIRouter(tags=["admin"])


# ── 已知模型列表 ────────────────────────────────────────────────────
AVAILABLE_MODELS: Dict[str, list[Dict[str, str]]] = {
    "text": [
        {"id": "MiniMax-M2.5",       "description": "最新旗舰文本模型，支持 ReAct 工具调用与深度思考"},
        {"id": "MiniMax-M3",         "description": "上一代文本模型"},
        {"id": "MiniMax-Text-01",    "description": "早期文本模型，上下文 256K tokens"},
    ],
    "speech": [
        {"id": "speech-2.8-hd",      "description": "高清语音合成"},
        {"id": "speech-2.3-hd",      "description": "上一代高清语音合成"},
        {"id": "speech-2.5-flow",    "description": "流式语音合成"},
    ],
    "music": [
        {"id": "music-2.6",          "description": "最新音乐生成模型"},
        {"id": "music-2.5",          "description": "上一代音乐生成模型"},
        {"id": "music-2.0",          "description": "经典音乐生成模型"},
        {"id": "music-cover",        "description": "音乐翻唱"},
        {"id": "music-2.6-free",     "description": "免费版音乐生成模型（测试用）"},
    ],
    "image": [
        {"id": "image-01",           "description": "标准图像生成"},
        {"id": "image-02",           "description": "高清图像生成"},
    ],
    "video": [
        {"id": "MiniMax-Hailuo-2.3", "description": "最新视频生成模型"},
        {"id": "MiniMax-Hailuo-2.2", "description": "上一代视频生成模型"},
        {"id": "MiniMax-Hailuo-2.1", "description": "早期视频生成模型"},
    ],
    "voice": [
        {"id": "male-qn-tianye",     "description": "男声 · 天野（默认）"},
        {"id": "female-shaonv",      "description": "女声 · 少女"},
        {"id": "female-yuansheng",   "description": "女声 · 原生"},
        {"id": "male-qingnian",      "description": "男声 · 青年"},
    ],
}


@router.get("/api/models")
async def list_models(
    capability: Optional[str] = Query(None, description="按能力筛选：text / speech / music / image / video / voice"),
):
    if capability:
        models = AVAILABLE_MODELS.get(capability, [])
        if not models:
            raise HTTPException(status_code=404, detail=f"未知的能力类型 '{capability}'")
        return {capability: models}
    return AVAILABLE_MODELS


# ── 通用请求透传 ────────────────────────────────────────────────────
@router.post("/v1/request")
async def generic_request(req: GenericRequest):
    c = get_client()
    result = await c.request(method=req.method.upper(), path=req.path, json=req.body_json, params=req.params)
    return result


# ── 主页 ────────────────────────────────────────────────────────────
@router.get("/", response_class=HTMLResponse)
async def root():
    return HTMLResponse(INDEX_HTML)


INDEX_HTML = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>MiniMax API 测试平台</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
         background: #f5f5f7; color: #1d1d1f; min-height: 100vh; }
  .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: #fff; padding: 48px 24px; text-align: center; }
  .header h1 { font-size: 2.2rem; font-weight: 700; margin-bottom: 8px; }
  .header p { opacity: 0.9; font-size: 1.05rem; }
  .container { max-width: 1200px; margin: 0 auto; padding: 32px 20px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
          gap: 20px; }
  .card { background: #fff; border-radius: 16px; padding: 24px; box-shadow: 0 2px 12px rgba(0,0,0,0.08);
          transition: transform 0.2s, box-shadow 0.2s; cursor: pointer;
          text-decoration: none; color: inherit; display: block; }
  .card:hover { transform: translateY(-4px); box-shadow: 0 8px 24px rgba(0,0,0,0.12); }
  .card-icon { font-size: 2.4rem; margin-bottom: 12px; }
  .card h3 { font-size: 1.15rem; margin-bottom: 6px; }
  .card p { font-size: 0.85rem; color: #86868b; line-height: 1.5; }
  .badge { display: inline-block; background: #e8f5e9; color: #2e7d32; font-size: 0.7rem;
           padding: 2px 8px; border-radius: 10px; margin-top: 8px; font-weight: 500; }
  .badge.stream { background: #e3f2fd; color: #1565c0; }
  .badge.async { background: #fff3e0; color: #e65100; }
  .footer { text-align: center; padding: 24px; color: #86868b; font-size: 0.85rem; }
  .api-info { background: #fff; border-radius: 12px; padding: 16px 20px; margin-top: 24px;
              box-shadow: 0 1px 6px rgba(0,0,0,0.06); }
  .api-info h3 { font-size: 1rem; margin-bottom: 8px; }
  .api-info code { background: #f0f0f0; padding: 2px 6px; border-radius: 4px;
                   font-size: 0.85rem; }
  .api-info a { color: #667eea; text-decoration: none; }
  .api-info a:hover { text-decoration: underline; }
</style>
</head>
<body>
<div class="header">
  <h1>🎛️ MiniMax API 测试平台</h1>
  <p>独立后端 · 直接调用 MiniMax 全能力 · 流式/同步全支持</p>
</div>
<div class="container">
  <div class="grid">
    <a href="/test/chat.html" class="card">
      <div class="card-icon">💬</div>
      <h3>文本聊天</h3>
      <p>SSE 流式对话 · 支持 MiniMax-M3/M2.5 模型</p>
      <span class="badge stream">流式 SSE</span>
    </a>
    <a href="/test/tts.html" class="card">
      <div class="card-icon">🔊</div>
      <h3>TTS 语音合成</h3>
      <p>文本转语音 · 流式输出 · 多种音色/参数调节</p>
      <span class="badge stream">流式</span>
      <span class="badge">同步</span>
    </a>
    <a href="/test/music.html" class="card">
      <div class="card-icon">🎵</div>
      <h3>音乐生成</h3>
      <p>AI 音乐创作 · 歌词生成 · 音乐翻唱</p>
      <span class="badge">同步</span>
    </a>
    <a href="/test/image.html" class="card">
      <div class="card-icon">🖼️</div>
      <h3>图像生成</h3>
      <p>文生图 · 图生图 · 多种尺寸比例</p>
      <span class="badge">同步</span>
    </a>
    <a href="/test/video.html" class="card">
      <div class="card-icon">🎬</div>
      <h3>视频生成</h3>
      <p>文生视频 · 图生视频 · 任务轮询查询</p>
      <span class="badge async">异步</span>
    </a>
    <a href="/test/voice.html" class="card">
      <div class="card-icon">🎤</div>
      <h3>音色克隆</h3>
      <p>上传音频样本 · 快速复刻 · 音色设计</p>
      <span class="badge">同步</span>
    </a>
    <a href="/test/files.html" class="card">
      <div class="card-icon">📁</div>
      <h3>文件管理</h3>
      <p>上传/查看/下载/删除 MiniMax 文件</p>
      <span class="badge">管理</span>
    </a>
    <a href="/test/jobs.html" class="card">
      <div class="card-icon">📋</div>
      <h3>任务管理</h3>
      <p>查询异步任务状态 · 任务列表</p>
      <span class="badge async">任务</span>
    </a>
  </div>

  <div class="api-info">
    <h3>🔗 API 文档</h3>
    <p>
      <code>GET <a href="/docs" target="_blank">/docs</a></code> Swagger UI 交互式文档 ·
      <code>GET <a href="/redoc" target="_blank">/redoc</a></code> ReDoc 文档
    </p>
  </div>
</div>
<div class="footer">
  MiniMax API Standalone Backend v1.0 · 基于 FastAPI + MiniMax Python SDK
</div>
</body>
</html>"""
