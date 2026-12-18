import { fetchJson, getGatewayUrl } from '@/shared/api/client'
import type { JobRecord } from '@/shared/types/api'

/** 将相对路径（如 "/v1/generated-music/...mp3"）解析为完整的网关 URL */
export function resolveMediaUrl(url: string | null | undefined): string {
  if (!url) return ''
  if (/^https?:\/\//i.test(url)) return url
  const gateway = getGatewayUrl()
  if (!gateway) return url
  return `${gateway}${url.startsWith('/') ? url : `/${url}`}`
}

export type ImageGenerationRequest = {
  model: string
  prompt: string
  aspectRatio?: string
  count?: number
  subjectReferenceFileId?: string
}

export type VideoGenerationRequest = {
  model: string
  prompt: string
  firstFrameFileId?: string
  duration?: number
  resolution?: string
}

export type MusicGenerationRequest = {
  model: string
  prompt: string
  lyrics?: string
  is_instrumental?: boolean
  lyricsOptimizer?: boolean
  referenceFileId?: string
  run_id?: string  // 后端据此更新任务状态，不依赖前端回调
}

export type GenerationResponse = JobRecord | { jobId: string }

export const generateImage = (request: ImageGenerationRequest) =>
  fetchJson<GenerationResponse>('/v1/images/generations', { method: 'POST', body: request })

export const generateVideo = (request: VideoGenerationRequest) =>
  fetchJson<GenerationResponse>('/v1/videos/generations', { method: 'POST', body: request })

export const generateMusic = (request: MusicGenerationRequest) =>
  fetchJson<GenerationResponse>('/v1/music/generations', { method: 'POST', body: request })

/** 流式音乐生成 — 通过 SSE 接收音频块，支持边收边播 */
export function generateMusicStream(
  request: MusicGenerationRequest,
  callbacks: {
    onChunk?: (audioB64: string, chunkSize: number) => void
    onDone?: (result: {
      audioUrl: string
      lyrics: string
      durationMs?: number
      totalSize?: number
      trace_id?: string
    }) => void
    onError?: (message: string) => void
    onStatus?: (message: string) => void
  },
): AbortController {
  const ac = new AbortController()
  const baseUrl = getGatewayUrl() || window.location.origin

  fetch(`${baseUrl}/v1/music/generations/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: ac.signal,
  }).then(async (response) => {
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      callbacks.onError?.(`HTTP ${response.status}: ${text.slice(0, 200)}`)
      return
    }
    const reader = response.body?.getReader()
    if (!reader) {
      callbacks.onError?.('响应体不可读')
      return
    }
    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''

      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed || !trimmed.startsWith('data: ')) continue
        const dataStr = trimmed.slice(6)
        if (dataStr === '[DONE]') continue

        try {
          const event = JSON.parse(dataStr)
          switch (event.type) {
            case 'chunk':
              callbacks.onChunk?.(event.audio, event.chunk_size ?? 0)
              break
            case 'status':
              callbacks.onStatus?.(event.message)
              break
            case 'done':
              callbacks.onDone?.({
                audioUrl: resolveMediaUrl(event.audioUrl),
                lyrics: event.lyrics ?? '',
                durationMs: event.duration_ms,
                totalSize: event.total_size,
                trace_id: event.trace_id,
              })
              break
            case 'error':
              callbacks.onError?.(event.message)
              break
          }
        } catch { /* ignore parse errors */ }
      }
    }
  }).catch((err) => {
    if (err.name !== 'AbortError') {
      callbacks.onError?.(err.message ?? String(err))
    }
  })

  return ac
}
