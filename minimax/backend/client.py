"""
MiniMax Backend — AsyncMiniMax Client Management
==================================================
Global client lifecycle: init (in lifespan) → get_client / get_music_client → close.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Optional

# ── SDK 导入 ──────────────────────────────────────────────────────
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "python-sdk"))
from minimax_api import AsyncMiniMax, Config, MiniMaxAPIError, Region

from config import settings

# ── 全局客户端 ──────────────────────────────────────────────────────
_client: Optional[AsyncMiniMax] = None
_music_client: Optional[AsyncMiniMax] = None  # 长超时客户端


def init_clients() -> None:
    """在 FastAPI lifespan 启动时调用，初始化 SDK 客户端。"""
    global _client, _music_client
    if not settings.api_key:
        print("⚠️  未设置 MINIMAX_API_KEY。请复制 .env.example 为 .env 并填入你的 API Key。")
        _client = None
        _music_client = None
        return

    region_enum = Region.MAINLAND if settings.region == "mainland" else Region.GLOBAL

    # 标准客户端（60秒超时）
    _client = AsyncMiniMax(
        config=Config(api_key=settings.api_key, region=region_enum)
    )
    # 长超时客户端（300秒，用于音乐生成等耗时操作）
    _music_client = AsyncMiniMax(
        config=Config(
            api_key=settings.api_key,
            region=region_enum,
            timeout=300.0,
        )
    )
    print(f"✅ MiniMax 客户端已初始化 (region={settings.region})")


async def close_clients() -> None:
    """在 FastAPI lifespan 关闭时调用，释放连接。"""
    if _client is not None:
        await _client.close()
    if _music_client is not None:
        await _music_client.close()


def get_client() -> AsyncMiniMax:
    if _client is None:
        raise RuntimeError("MiniMax 客户端尚未初始化，请先设置有效的 API Key")
    return _client


def get_music_client() -> AsyncMiniMax:
    """返回长超时客户端，用于音乐生成等耗时操作"""
    if _music_client is None:
        raise RuntimeError("MiniMax 客户端尚未初始化，请先设置有效的 API Key")
    return _music_client
