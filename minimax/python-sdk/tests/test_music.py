"""SDK 音乐资源完整测试套件。

覆盖范围：
  - music_generation 基础参数透传
  - music_generation 带 reference_file_id（音频旋律参考）
  - music_generation 带 extra 扩展字段
  - lyrics_generation write_full_song / edit 模式
  - lyrics_generation 无效 mode 校验
  - music_cover_preprocess audio_url / audio_base64 模式
  - music_cover_preprocess 参数互斥校验
  - music_cover audio_url / audio_base64 / cover_feature_id 三种来源
  - music_cover 缺少来源时的校验
  - 同步 AsyncMusicResource 对应方法
"""

from __future__ import annotations

import json
from typing import Any

import httpx
import pytest
from minimax_api import Config, MiniMax
from minimax_api.client import AsyncMiniMax


# ─── 工厂 ────────────────────────────────────────────────────────
_MUSIC_RESPONSE = {
    "data": {
        "audio": "aabbccdd",  # hex 占位
        "lyrics": "Sunny day, come what may...",
    },
    "extra_info": {"music_duration": 30_000},
    "trace_id": "t-music-001",
    "base_resp": {"status_code": 0, "status_msg": "success"},
}

_LYRICS_RESPONSE = {
    "lyrics": "Verse 1\nSunny day...\n\nChorus\n...",
    "base_resp": {"status_code": 0},
}

_COVER_PREPROCESS_RESPONSE = {
    "data": {"cover_feature_id": "cf-abc123"},
    "base_resp": {"status_code": 0},
}


def _mock_handler(response_body: dict, status: int = 200) -> Any:
    """返回一个 MockTransport handler，每次调用都返回固定响应。"""
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json=response_body, request=request)
    return handler


def _make_sdk(handler: Any) -> MiniMax:
    return MiniMax(
        Config(api_key="test-key"),
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
    )


# ═══════════════════════════════════════════════════════════════════
# 1. music_generation — 基础
# ═══════════════════════════════════════════════════════════════════
class TestMusicGeneration:

    def test_basic(self) -> None:
        """基本音乐生成：model + prompt，验证请求 body 和返回结果。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        result = sdk.music.music_generation(model="music-2.0", prompt="轻快的流行歌曲")

        # 请求验证
        assert requests[-1].url.path == "/v1/music_generation"
        body = json.loads(requests[-1].content)
        assert body["model"] == "music-2.0"
        assert body["prompt"] == "轻快的流行歌曲"
        assert "lyrics" not in body
        assert "reference_file_id" not in body

        # 响应验证
        assert result.raw["trace_id"] == "t-music-001"
        assert result.raw["base_resp"]["status_code"] == 0

    def test_with_lyrics(self) -> None:
        """携带 lyrics 参数。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_generation(
            model="music-2.5",
            prompt="摇滚风格",
            lyrics="Oh yeah!\nRock and roll!",
        )
        body = json.loads(requests[-1].content)
        assert body["lyrics"] == "Oh yeah!\nRock and roll!"

    def test_with_reference_file_id(self) -> None:
        """音频旋律参考生成音乐：传递 reference_file_id。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_generation(
            model="music-2.6",
            prompt="参考这个旋律的风格",
            reference_file_id="file-melody-001",
        )
        body = json.loads(requests[-1].content)
        assert body["reference_file_id"] == "file-melody-001"
        assert body["model"] == "music-2.6"
        assert body["prompt"] == "参考这个旋律的风格"

    def test_with_extra(self) -> None:
        """extra 字段合并到请求体。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_generation(
            model="music-2.0",
            prompt="test",
            extra={"duration": 60, "lyrics_optimizer": True},
        )
        body = json.loads(requests[-1].content)
        assert body["duration"] == 60
        assert body["lyrics_optimizer"] is True

    def test_with_kwargs(self) -> None:
        """**kwargs 透传到请求体。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_generation(
            model="music-2.0",
            prompt="test",
            is_instrumental=True,
            audio_setting={"quality": "high"},
        )
        body = json.loads(requests[-1].content)
        assert body["is_instrumental"] is True
        assert body["audio_setting"] == {"quality": "high"}

    def test_none_values_omitted(self) -> None:
        """None 值不应该出现在请求体中。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_generation(model="music-2.0", prompt="test", reference_file_id=None)
        body = json.loads(requests[-1].content)
        assert "reference_file_id" not in body
        assert list(body.keys()) == ["model", "prompt"]


# ═══════════════════════════════════════════════════════════════════
# 2. lyrics_generation
# ═══════════════════════════════════════════════════════════════════
class TestLyricsGeneration:

    def test_write_full_song(self) -> None:
        """完整创作模式。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_LYRICS_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        result = sdk.music.lyrics_generation(
            mode="write_full_song",
            prompt="一首关于夏天的歌",
            title="夏日",
        )
        assert requests[-1].url.path == "/v1/lyrics_generation"
        body = json.loads(requests[-1].content)
        assert body["mode"] == "write_full_song"
        assert body["prompt"] == "一首关于夏天的歌"
        assert body["title"] == "夏日"
        assert result.raw["lyrics"] == _LYRICS_RESPONSE["lyrics"]

    def test_edit_mode(self) -> None:
        """编辑模式。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_LYRICS_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.lyrics_generation(
            mode="edit",
            lyrics="旧的歌词",
        )
        body = json.loads(requests[-1].content)
        assert body["mode"] == "edit"
        assert body["lyrics"] == "旧的歌词"

    def test_invalid_mode(self) -> None:
        """无效 mode 应抛出 ValueError。"""
        sdk = _make_sdk(lambda r: httpx.Response(200, json={}, request=r))
        with pytest.raises(ValueError, match="mode must be"):
            sdk.music.lyrics_generation(mode="invalid_mode", prompt="test")

    def test_kwargs_passthrough(self) -> None:
        """lyrics_generation 不接受 **kwargs（不存在透传），但 extra 生效。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_LYRICS_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.lyrics_generation(
            mode="write_full_song",
            prompt="test",
            extra={"custom_field": "val"},
        )
        body = json.loads(requests[-1].content)
        assert body["custom_field"] == "val"


# ═══════════════════════════════════════════════════════════════════
# 3. music_cover_preprocess
# ═══════════════════════════════════════════════════════════════════
class TestMusicCoverPreprocess:

    def test_with_audio_url(self) -> None:
        """通过 audio_url 预处理。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_COVER_PREPROCESS_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        result = sdk.music.music_cover_preprocess(audio_url="https://example.com/song.mp3")
        assert requests[-1].url.path == "/v1/music_cover_preprocess"
        body = json.loads(requests[-1].content)
        assert body["audio_url"] == "https://example.com/song.mp3"
        assert "audio_base64" not in body
        assert result.raw["data"]["cover_feature_id"] == "cf-abc123"

    def test_with_audio_base64(self) -> None:
        """通过 audio_base64 预处理。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_COVER_PREPROCESS_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_cover_preprocess(audio_base64="AAAAaaabbb==")
        body = json.loads(requests[-1].content)
        assert body["audio_base64"] == "AAAAaaabbb=="
        assert "audio_url" not in body

    def test_both_missing(self) -> None:
        """audio_url 和 audio_base64 都缺失时报错。"""
        sdk = _make_sdk(lambda r: httpx.Response(200, json={}, request=r))
        with pytest.raises(ValueError, match="provide exactly one"):
            sdk.music.music_cover_preprocess()

    def test_both_provided(self) -> None:
        """同时提供 audio_url 和 audio_base64 时报错。"""
        sdk = _make_sdk(lambda r: httpx.Response(200, json={}, request=r))
        with pytest.raises(ValueError, match="provide exactly one"):
            sdk.music.music_cover_preprocess(
                audio_url="https://example.com/song.mp3",
                audio_base64="AAAAaaabbb==",
            )

    def test_with_extra(self) -> None:
        """预处理携带 extra 字段。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_COVER_PREPROCESS_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_cover_preprocess(
            audio_url="https://example.com/song.mp3",
            extra={"custom_field": "val"},
        )
        body = json.loads(requests[-1].content)
        assert body["custom_field"] == "val"


# ═══════════════════════════════════════════════════════════════════
# 4. music_cover
# ═══════════════════════════════════════════════════════════════════
class TestMusicCover:

    def test_with_audio_url(self) -> None:
        """通过 audio_url 翻唱。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_cover(
            prompt="用摇滚风格翻唱",
            audio_url="https://example.com/original.mp3",
        )
        assert requests[-1].url.path == "/v1/music_generation"
        body = json.loads(requests[-1].content)
        assert body["model"] == "music-cover"
        assert body["audio_url"] == "https://example.com/original.mp3"
        assert "audio_base64" not in body
        assert "cover_feature_id" not in body

    def test_with_audio_base64(self) -> None:
        """通过 audio_base64 翻唱。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_cover(prompt="翻唱", audio_base64="AAAAaaabbb==")
        body = json.loads(requests[-1].content)
        assert body["audio_base64"] == "AAAAaaabbb=="

    def test_with_cover_feature_id(self) -> None:
        """通过 cover_feature_id 翻唱（预处理后）。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_cover(prompt="翻唱", cover_feature_id="cf-abc123")
        body = json.loads(requests[-1].content)
        assert body["cover_feature_id"] == "cf-abc123"

    def test_with_lyrics(self) -> None:
        """翻唱携带自定义歌词。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_cover(
            prompt="翻唱",
            audio_url="https://example.com/song.mp3",
            lyrics="新歌词内容",
        )
        body = json.loads(requests[-1].content)
        assert body["lyrics"] == "新歌词内容"

    def test_missing_source(self) -> None:
        """没有提供任何音频来源时报错。"""
        sdk = _make_sdk(lambda r: httpx.Response(200, json={}, request=r))
        with pytest.raises(ValueError, match="requires exactly one"):
            sdk.music.music_cover(prompt="翻唱")

    def test_multiple_sources(self) -> None:
        """提供了多个音频来源时报错。"""
        sdk = _make_sdk(lambda r: httpx.Response(200, json={}, request=r))
        with pytest.raises(ValueError, match="requires exactly one"):
            sdk.music.music_cover(
                prompt="翻唱",
                audio_url="https://example.com/song.mp3",
                cover_feature_id="cf-abc123",
            )

    def test_kwargs_passthrough(self) -> None:
        """**kwargs 透传到 music_cover 请求体中。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_cover(
            prompt="翻唱",
            audio_url="https://example.com/song.mp3",
            is_instrumental=True,
        )
        body = json.loads(requests[-1].content)
        assert body["is_instrumental"] is True

    def test_extra_merging(self) -> None:
        """extra 字段合并到翻唱请求体。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        sdk = _make_sdk(handler)
        sdk.music.music_cover(
            prompt="翻唱",
            audio_url="https://example.com/song.mp3",
            extra={"duration": 90},
        )
        body = json.loads(requests[-1].content)
        assert body["duration"] == 90


# ═══════════════════════════════════════════════════════════════════
# 5. AsyncMusicResource — 异步版本核心场景
# ═══════════════════════════════════════════════════════════════════
@pytest.mark.asyncio
class TestAsyncMusicGeneration:

    async def test_basic(self) -> None:
        """异步基本音乐生成。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            sdk = AsyncMiniMax(
                Config(api_key="test-key"),
                http_client=http,
            )
            result = await sdk.music.music_generation(
                model="music-2.0",
                prompt="异步测试",
            )
            body = json.loads(requests[-1].content)
            assert body["model"] == "music-2.0"
            assert body["prompt"] == "异步测试"
            assert result.raw["trace_id"] == "t-music-001"

    async def test_with_reference_file_id(self) -> None:
        """异步——音频旋律参考生成音乐。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            sdk = AsyncMiniMax(Config(api_key="test-key"), http_client=http)
            await sdk.music.music_generation(
                model="music-2.6",
                prompt="参考旋律生成",
                reference_file_id="file-melody-async-001",
            )
            body = json.loads(requests[-1].content)
            assert body["reference_file_id"] == "file-melody-async-001"

    async def test_async_lyrics_generation(self) -> None:
        """异步歌词生成。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_LYRICS_RESPONSE, request=r)

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            sdk = AsyncMiniMax(Config(api_key="test-key"), http_client=http)
            result = await sdk.music.lyrics_generation(
                mode="write_full_song",
                prompt="异步歌词",
            )
            assert result.raw["lyrics"] == _LYRICS_RESPONSE["lyrics"]

    async def test_async_music_cover(self) -> None:
        """异步音乐翻唱（cover_feature_id 模式）。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_MUSIC_RESPONSE, request=r)

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            sdk = AsyncMiniMax(Config(api_key="test-key"), http_client=http)
            await sdk.music.music_cover(
                prompt="异步翻唱",
                cover_feature_id="cf-async-001",
            )
            body = json.loads(requests[-1].content)
            assert body["cover_feature_id"] == "cf-async-001"
            assert body["model"] == "music-cover"

    async def test_async_cover_preprocess(self) -> None:
        """异步翻唱预处理。"""
        requests: list[httpx.Request] = []
        def handler(r: httpx.Request) -> httpx.Response:
            requests.append(r)
            return httpx.Response(200, json=_COVER_PREPROCESS_RESPONSE, request=r)

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            sdk = AsyncMiniMax(Config(api_key="test-key"), http_client=http)
            result = await sdk.music.music_cover_preprocess(
                audio_url="https://example.com/song.mp3",
            )
            assert result.raw["data"]["cover_feature_id"] == "cf-abc123"

    async def test_invalid_mode_async(self) -> None:
        """异步歌词生成无效 mode 校验。"""
        async def handler(r: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json={})
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            sdk = AsyncMiniMax(Config(api_key="test-key"), http_client=http)
            with pytest.raises(ValueError, match="mode must be"):
                await sdk.music.lyrics_generation(mode="bad", prompt="test")
