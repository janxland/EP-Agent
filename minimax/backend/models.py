"""
MiniMax Backend — Pydantic Models
==================================
All request/response models shared across routers.
"""

from __future__ import annotations

from typing import Any, Dict, Optional

from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    model: str = "MiniMax-M3"
    messages: list[Dict[str, Any]]
    temperature: Optional[float] = None
    top_p: Optional[float] = None
    max_tokens: Optional[int] = None
    stream: bool = True


class TTSRequest(BaseModel):
    model: str = "speech-2.8-hd"
    text: str
    voice_id: str = "male-qn-tianye"
    speed: float = 1.0
    volume: Optional[float] = None
    pitch: Optional[int] = None
    format: str = "mp3"
    sample_rate: int = 32000
    bitrate: int = 128000
    stream: bool = False
    subtitle_enable: bool = False
    run_id: Optional[str] = None


class MusicRequest(BaseModel):
    model: str = "music-2.6-free"
    prompt: Optional[str] = None
    lyrics: Optional[str] = None
    duration: Optional[int] = None
    stream: bool = False
    output_format: str = "hex"
    audio_setting: Optional[Dict[str, Any]] = None
    lyrics_optimizer: bool = False
    instrumental: bool = Field(False, alias="is_instrumental")
    reference_file_id: Optional[str] = Field(None, alias="referenceFileId")
    run_id: Optional[str] = None
    extra: Optional[Dict[str, Any]] = None

    model_config = {"populate_by_name": True}


class LyricsRequest(BaseModel):
    mode: str = "write_full_song"
    prompt: Optional[str] = None
    lyrics: Optional[str] = None
    title: Optional[str] = None


class ImageRequest(BaseModel):
    model: str = "image-01"
    prompt: str
    aspect_ratio: Optional[str] = Field(None, alias="aspectRatio")
    aspectRatio: Optional[str] = None  # 兼容前端驼峰命名
    subject_reference: Optional[list[Dict[str, Any]]] = Field(None, alias="subjectReferenceFileId")
    subjectReferenceFileId: Optional[str] = None  # 兼容前端
    run_id: Optional[str] = None
    extra: Optional[Dict[str, Any]] = None


class VideoRequest(BaseModel):
    model: str = "MiniMax-Hailuo-2.3"
    prompt: str
    first_frame_image: Optional[str] = Field(None, alias="firstFrameFileId")
    firstFrameFileId: Optional[str] = None  # 兼容前端驼峰命名
    duration: Optional[int] = None
    resolution: Optional[str] = None
    run_id: Optional[str] = None


class VoiceCloneRequest(BaseModel):
    voice_id: str
    file_id: str
    clone_prompt: Optional[Dict[str, Any]] = None


class VoiceDesignRequest(BaseModel):
    prompt: str
    preview_text: str = "你好，我是通过 AI 设计的语音助手。"
    voice_id: Optional[str] = None


class ChatMessageRequest(BaseModel):
    id: str
    role: str  # 'user' | 'assistant'
    content: str
    created_at: str = ""


class RunSaveRequest(BaseModel):
    id: str
    capability: str
    label: str
    status: str = "running"
    started_at: float = 0.0
    completed_at: float | None = None
    result: str | None = None


class RunUpdateRequest(BaseModel):
    status: str | None = None
    completed_at: float | None = None
    result: str | None = None


class GenericRequest(BaseModel):
    method: str = "POST"
    path: str
    body_json: Optional[Dict[str, Any]] = Field(None, alias="json")
    params: Optional[Dict[str, Any]] = None
