"""
MiniMax API Standalone Backend
================================
FastAPI 服务器，直接封装 MiniMax Python SDK，提供所有 API 的 REST 端点。

路由按领域拆分在 routers/ 目录中，每个模块独立维护。
配置文件在 config.py，客户端管理在 client.py，数据模型在 models.py。
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Awaitable, Callable

# ── SDK 导入（必须先于其他模块，因为 client.py 依赖 sys.path） ──────
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "python-sdk"))

import uvicorn
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from minimax_api import MiniMaxAPIError

from config import settings, DB_PATH, MUSIC_OUTPUT_DIR, TEST_DIR
from client import init_clients, close_clients
from database import init_db, router as persistence_router
from routers import (
    text as text_router,
    speech as speech_router,
    voice as voice_router,
    music as music_router,
    image as image_router,
    video as video_router,
    files as files_router,
    jobs as jobs_router,
    media as media_router,
    admin as admin_router,
)


# ===================================================================
# Lifespan — 启动/关闭时管理数据库 & 客户端
# ===================================================================
@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    print(f"🗄️  数据库已初始化: {DB_PATH}")
    init_clients()
    yield
    await close_clients()


# ===================================================================
# App 创建
# ===================================================================
app = FastAPI(
    title="MiniMax API Standalone Backend",
    description="独立后端，直接调用 MiniMax 所有 API（含流式 TTS/流式 Chat）",
    version="2.0.0",
    lifespan=lifespan,
)

# 挂载静态测试页
if TEST_DIR.exists():
    app.mount("/test", StaticFiles(directory=str(TEST_DIR)), name="test")
# 挂载生成音乐静态目录，用于前端直接播放
app.mount("/v1/generated-music", StaticFiles(directory=str(MUSIC_OUTPUT_DIR)), name="generated-music")

# CORS — 允许前端跨域访问
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ===================================================================
# 全局异常处理 — 统一 MiniMax API 错误格式
# ===================================================================
class MiniMaxErrorMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        try:
            return await call_next(request)
        except MiniMaxAPIError as e:
            return JSONResponse(
                status_code=400,
                content={"detail": str(e)}),

app.add_middleware(MiniMaxErrorMiddleware)


# ===================================================================
# 注册领域路由
# ===================================================================
app.include_router(text_router.router)
app.include_router(speech_router.router)
app.include_router(voice_router.router)
app.include_router(music_router.router)
app.include_router(image_router.router)
app.include_router(video_router.router)
app.include_router(files_router.router)
app.include_router(jobs_router.router)
app.include_router(media_router.router)
app.include_router(admin_router.router)
app.include_router(persistence_router)


# ===================================================================
# 启动
# ===================================================================
if __name__ == "__main__":
    if not settings.api_key:
        print("=" * 60)
        print("  ⚠️  未检测到 MINIMAX_API_KEY")
        print("  请复制 .env.example 为 .env 并填入你的 API Key")
        print("  API Key 获取地址: https://platform.minimaxi.com")
        print("=" * 60)
    print(f"🚀 启动 MiniMax API 后端于 http://0.0.0.0:{settings.port}")
    print(f"📖 API 文档: http://localhost:{settings.port}/docs")
    print(f"🧪 测试页:   http://localhost:{settings.port}")
    uvicorn.run("main:app", host="0.0.0.0", port=settings.port, reload=True)
