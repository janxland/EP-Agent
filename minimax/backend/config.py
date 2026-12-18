"""
MiniMax Backend — Config
=========================
Settings, paths, and constants used across all modules.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

# ── 加载 .env ──────────────────────────────────────────────────────
load_dotenv()


class Settings:
    api_key: str = os.getenv("MINIMAX_API_KEY", "")
    region: str = os.getenv("MINIMAX_REGION", "mainland")
    port: int = int(os.getenv("PORT", "8000"))


settings = Settings()

# ── 目录路径 ────────────────────────────────────────────────────────
BACKEND_DIR = Path(__file__).resolve().parent

DB_DIR = BACKEND_DIR / "data"
DB_DIR.mkdir(exist_ok=True)
DB_PATH = str(DB_DIR / "minimax.db")

MUSIC_OUTPUT_DIR = BACKEND_DIR / "generated_music"
MUSIC_OUTPUT_DIR.mkdir(exist_ok=True)

MEDIA_CACHE = BACKEND_DIR / "media_cache"
MEDIA_CACHE.mkdir(exist_ok=True)

TEST_DIR = BACKEND_DIR / "test"

# ── MiniMax API 端点 ───────────────────────────────────────────────
def get_minimax_base() -> str:
    return (
        "https://api.minimaxi.com"
        if settings.region == "mainland"
        else "https://api.minimax.io"
    )
