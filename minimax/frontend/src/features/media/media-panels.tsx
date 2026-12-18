'use client'

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { ImageIcon, Music2, Video } from 'lucide-react'
import { generateImage, generateMusicStream, generateVideo, resolveMediaUrl } from '@/shared/api/domains/media'
import { uploadFile } from '@/shared/api/domains/files'
import { getErrorMessage } from '@/shared/lib/errors'
import { uuid } from '@/lib/uuid'
import { useConsoleStore, type CapabilityId } from '@/state/console-store'
import { CapabilityForm } from '@/features/speech/speech-panel'
import { Field, Input, PrimaryButton, Select, Textarea } from '@/components/ui/form-controls'
import { FileUpload } from '@/components/ui/file-upload'
import { ErrorNotice, LoadingNotice } from '@/components/ui/status'
import { ResultPanel } from '@/components/ui/result-panel'

type Kind = 'image' | 'video' | 'music'
const config = {
  image: { title: 'Image Generation', subtitle: '通过网关创建图像生成任务。', model: 'image-01', icon: ImageIcon },
  video: { title: 'Video Generation', subtitle: '通过网关创建文本或首帧驱动的视频任务。', model: 'MiniMax-Hailuo-02', icon: Video },
  music: { title: 'Music Generation', subtitle: '通过网关提交音乐生成任务并在 Jobs 中跟踪。', model: 'music-2.6-free', icon: Music2 },
} satisfies Record<Kind, { title: string; subtitle: string; model: string; icon: typeof ImageIcon }>

/** 格式化时长（毫秒 → mm:ss） */
function formatDuration(ms: number | undefined | null): string {
  if (!ms) return ''
  const totalSec = Math.round(ms / 1000)
  const min = Math.floor(totalSec / 60)
  const sec = totalSec % 60
  return `${min}:${sec.toString().padStart(2, '0')}`
}

/** 格式化文件大小 */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
}

// ── 流式音乐结果面板（基于 MediaSource API 边收边播） ───────────
function StreamingMusicPanel({
  request,
  onProgress,
  onComplete,
  onError,
}: {
  request: { model: string; prompt: string; lyrics?: string; is_instrumental?: boolean; referenceFileId?: string; run_id?: string }
  onProgress: (receivedBytes: number, chunks: number) => void
  onComplete: (result: {
    audioUrl: string
    lyrics: string
    durationMs?: number
    totalSize?: number
    trace_id?: string
  }) => void
  onError: (message: string) => void
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const msRef = useRef<MediaSource | null>(null)
  const sbRef = useRef<SourceBuffer | null>(null)
  const queueRef = useRef<Uint8Array[]>([])
  const appendingRef = useRef(false)
  const finishedRef = useRef(false)
  const audioUrlRef = useRef<string>('')
  const streamStartRef = useRef<number>(0)
  const canPlayRef = useRef(false)
  const [phase, setPhase] = useState<'connecting' | 'streaming' | 'done' | 'error'>('connecting')
  const [statusMsg, setStatusMsg] = useState('')
  const [receivedBytes, setReceivedBytes] = useState(0)
  const [chunks, setChunks] = useState(0)
  const [errorMsg, setErrorMsg] = useState('')
  // 缓冲进度（百分比 0-100）
  const [bufferedPct, setBufferedPct] = useState(0)
  // 已耗时（秒）
  const [elapsedSec, setElapsedSec] = useState(0)
  // 每片传输日志
  const [chunkLogs, setChunkLogs] = useState<{ seq: number; ms: number; size: number; cumulative: number }[]>([])
  const logRef = useRef<HTMLDivElement | null>(null)

  /** 尝试向 SourceBuffer 追加数据，一次尽可能多塞几个队列中的 chunk */
  const tryAppend = useCallback(() => {
    const sb = sbRef.current
    const ms = msRef.current
    if (!sb || !ms || ms.readyState !== 'open') return
    if (sb.updating || appendingRef.current) return
    if (queueRef.current.length === 0) {
      if (finishedRef.current) {
        try { ms.endOfStream() } catch { /* ignore */ }
      }
      return
    }
    appendingRef.current = true

    // 合并且在队列中的多个小 chunk，减少 appendBuffer 调用次数
    let merged = queueRef.current.shift()!
    while (queueRef.current.length > 0 && merged.length < 256 * 1024) {
      const next = queueRef.current[0]
      if (!next || merged.length + next.length > 512 * 1024) break
      queueRef.current.shift()
      const combined = new Uint8Array(merged.length + next.length)
      combined.set(merged)
      combined.set(next, merged.length)
      merged = combined
    }

    try {
      sb.appendBuffer(merged.buffer as unknown as ArrayBuffer)
    } catch (e) {
      console.error('appendBuffer 失败:', e)
      appendingRef.current = false
    }
  }, [])

  // 初始化 MediaSource + SourceBuffer（仅运行一次）
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    if (typeof MediaSource === 'undefined') {
      setErrorMsg('当前浏览器不支持 MediaSource API，无法边收边播')
      setPhase('error')
      onError('浏览器不支持 MediaSource API')
      return
    }

    const ms = new MediaSource()
    msRef.current = ms
    const objUrl = URL.createObjectURL(ms)
    audio.src = objUrl

    ms.addEventListener('sourceopen', () => {
      try {
        const sb = ms.addSourceBuffer('audio/mpeg')
        sbRef.current = sb
        sb.addEventListener('updateend', () => {
          appendingRef.current = false
          tryAppend()
        })
        sb.addEventListener('error', (e) => console.warn('SourceBuffer error', e))
        setPhase('streaming')
      } catch (e) {
        const msg = `创建 SourceBuffer 失败: ${(e as Error).message}`
        console.error(msg, e)
        setErrorMsg(msg)
        setPhase('error')
        onError(msg)
      }
    })

    return () => { URL.revokeObjectURL(objUrl) }
  }, [onError, tryAppend])

  // 计时器：流式期间每秒更新已耗时
  useEffect(() => {
    if (phase !== 'streaming') return
    const id = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - streamStartRef.current) / 1000))
    }, 1000)
    return () => clearInterval(id)
  }, [phase])

  // 流式结束后切换音频源时重置缓冲百分比
  useEffect(() => {
    if (phase !== 'done') return
    // 等 MediaSource endOfStream 完成后再计算
    const id = setTimeout(() => {
      const audio = audioRef.current
      if (!audio) return
      const dur = audio.duration
      if (dur && isFinite(dur) && dur > 0) {
        try {
          const b = audio.buffered
          if (b.length > 0) {
            const pct = Math.min(100, Math.round((b.end(b.length - 1) / dur) * 100))
            setBufferedPct(pct)
          }
        } catch { /* ignore */ }
      }
    }, 200)
    return () => clearTimeout(id)
  }, [phase])

  // 仅在音频自然播放完毕后切到文件 URL，方便用户重新播放
  // 不监听 play/seeking，避免中途中断流式播放
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    const switchToFileUrl = () => {
      const url = audioUrlRef.current
      const ms = msRef.current
      if (url && ms?.readyState === 'ended' && audio.src !== url) {
        audio.src = url
        audio.load()
        setBufferedPct(100)
      }
    }

    audio.addEventListener('ended', switchToFileUrl)
    return () => {
      audio.removeEventListener('ended', switchToFileUrl)
    }
  }, [])

  // 启动流式生成（仅运行一次）
  useEffect(() => {
    streamStartRef.current = Date.now()
    const bytesRef = { total: 0 }
    const chunkCountRef = { count: 0 }

    const ac = generateMusicStream(request, {
      onStatus: (message: string) => {
        setStatusMsg(message)
      },
      onChunk: (audioB64: string, chunkSize: number) => {
        // base64 → Uint8Array
        const binary = atob(audioB64)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
        queueRef.current.push(bytes)

        bytesRef.total += chunkSize
        chunkCountRef.count += 1
        const now = Date.now()
        const elapsedMs = now - streamStartRef.current

        // 追加传输日志
        setChunkLogs((prev) => [...prev, {
          seq: chunkCountRef.count,
          ms: elapsedMs,
          size: chunkSize,
          cumulative: bytesRef.total,
        }])

        setReceivedBytes(bytesRef.total)
        setChunks(chunkCountRef.count)
        onProgress(bytesRef.total, chunkCountRef.count)
        tryAppend()

        // 首个 chunk 到齐后启动播放
        if (!canPlayRef.current && audioRef.current && chunkCountRef.count >= 2) {
          canPlayRef.current = true
          audioRef.current.play().catch(() => {})
        }
      },
      onDone: (result) => {
        audioUrlRef.current = result.audioUrl
        finishedRef.current = true
        setPhase('done')
        setStatusMsg('')
        if (queueRef.current.length === 0 && !appendingRef.current && msRef.current?.readyState === 'open') {
          try { msRef.current.endOfStream() } catch { /* ignore */ }
        }
        onComplete(result)
      },
      onError: (message: string) => {
        setErrorMsg(message)
        setPhase('error')
        setStatusMsg('')
        onError(message)
      },
    })

    return () => { ac.abort() }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const elapsed = (Date.now() - streamStartRef.current) / 1000
  const speed = receivedBytes > 0 && elapsed > 0 ? (receivedBytes / elapsed / 1024) : 0

  // 状态描述
  const phaseLabel = statusMsg || {
    connecting: '准备中…',
    streaming: '接收音频流…',
    done: '生成完成',
    error: '出错',
  }[phase]

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      {/* ── 状态头 ── */}
      <header className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-800">
          {phase === 'error' ? (
            <><span className="inline-block h-2 w-2 rounded-full bg-red-500" />{phaseLabel}</>
          ) : phase === 'done' ? (
            <><span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />{phaseLabel}</>
          ) : (
            <><span className="inline-block h-2 w-2 animate-pulse rounded-full bg-orange-500" />{phaseLabel}</>
          )}
        </h3>
        <span className="text-xs text-zinc-400">
          {receivedBytes > 0 ? `${formatSize(receivedBytes)}` : ''}
          {speed > 0 ? ` · ${speed.toFixed(0)} KB/s` : ''}
          {elapsedSec > 0 ? ` · ${elapsedSec}s` : ''}
        </span>
      </header>

      {/* ── 音频播放器 ── */}
      <div className="border-b border-zinc-100 bg-zinc-50 p-4">
        <audio
          ref={audioRef}
          controls
          autoPlay
          className="w-full"
        />

        {/* ── 流式传输进度 ── */}
        {phase === 'streaming' && receivedBytes > 0 && (
          <div className="mt-2">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>已接收 {formatSize(receivedBytes)}</span>
              <span>{chunks} 个数据块</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-200">
              {/* 流式期间无法获取总大小，改用 indeterminate 动画 */}
              <div className="h-full w-1/3 animate-pulse rounded-full bg-orange-400" style={{ animationDuration: '2s' }} />
            </div>
          </div>
        )}

        {/* ── 完成后的缓冲进度 ── */}
        {phase === 'done' && bufferedPct > 0 && (
          <div className="mt-2">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>缓冲 {bufferedPct}%</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-200">
              <div
                className="h-full rounded-full bg-emerald-400 transition-all duration-500"
                style={{ width: `${bufferedPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* ── 传输日志 ── */}
      {chunkLogs.length > 0 && (
        <details className="border-b border-zinc-100">
          <summary className="flex cursor-pointer items-center justify-between px-4 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-700 select-none">
            <span>📋 传输日志（{chunkLogs.length} 片）</span>
            <span className="text-[10px] text-zinc-400">
              共 {formatSize(receivedBytes)} · {elapsedSec}s
            </span>
          </summary>
          <div ref={logRef} className="max-h-48 overflow-auto px-4 pb-3">
            <table className="w-full text-[11px] leading-relaxed text-zinc-500">
              <thead>
                <tr className="text-zinc-400">
                  <th className="w-10 text-left font-normal">#</th>
                  <th className="w-20 text-left font-normal">耗时</th>
                  <th className="w-20 text-right font-normal">大小</th>
                  <th className="text-right font-normal">累计</th>
                  <th className="w-12 text-right font-normal">速率</th>
                </tr>
              </thead>
              <tbody>
                {chunkLogs.map((log) => {
                  const speed = log.ms > 0 ? (log.size / log.ms * 1000 / 1024) : 0
                  return (
                    <tr key={log.seq}>
                      <td className="text-zinc-400">{log.seq}</td>
                      <td>+{log.ms}ms</td>
                      <td className="text-right">{formatSize(log.size)}</td>
                      <td className="text-right">{formatSize(log.cumulative)}</td>
                      <td className="text-right">{speed > 0 ? `${speed.toFixed(0)}` : '-'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {/* ── 歌词 ── */}
      {phase === 'done' && request.lyrics ? (
        <details className="border-b border-zinc-100">
          <summary className="cursor-pointer px-4 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-700 select-none">📝 查看歌词</summary>
          <pre className="whitespace-pre-wrap px-4 pb-4 font-mono text-xs leading-6 text-zinc-600">{request.lyrics}</pre>
        </details>
      ) : null}

      {errorMsg ? <div className="px-4 py-3 text-xs text-red-600">⚠️ {errorMsg}</div> : null}
    </section>
  )
}

// ── 普通（非流式）音乐结果面板 ─────────────────────────────────
function MusicResultPanel({ result }: { result: any }) {
  if (!result) return null
  const { audioUrl: rawUrl, lyrics, extra_info, model } = result
  const audioUrl = resolveMediaUrl(rawUrl)
  const duration = extra_info?.music_duration
  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      <header className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
        <h3 className="text-sm font-semibold text-zinc-800">生成完成</h3>
        <span className="text-xs text-zinc-400">{model}</span>
      </header>
      {audioUrl ? (
        <div className="border-b border-zinc-100 bg-zinc-50 p-4">
          <audio controls src={audioUrl} className="w-full" autoPlay />
          {duration ? <p className="mt-2 text-xs text-zinc-400">时长：{formatDuration(duration)}</p> : null}
        </div>
      ) : null}
      {lyrics ? (
        <details className="border-b border-zinc-100">
          <summary className="cursor-pointer px-4 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-700 select-none">📝 查看歌词</summary>
          <pre className="whitespace-pre-wrap px-4 pb-4 font-mono text-xs leading-6 text-zinc-600">{lyrics}</pre>
        </details>
      ) : null}
      <details>
        <summary className="cursor-pointer px-4 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-700 select-none">🔍 查看原始响应</summary>
        <pre className="max-h-48 overflow-auto bg-zinc-950 p-4 font-mono text-xs leading-6 text-zinc-200">{JSON.stringify(result, null, 2)}</pre>
      </details>
    </section>
  )
}

const MUSIC_MODELS = [
  { id: 'music-2.6', label: 'music-2.6（最新）' },
  { id: 'music-2.6-free', label: '🎯 music-2.6-free（免费测试）' },
  { id: 'music-2.5', label: 'music-2.5' },
  { id: 'music-2.0', label: 'music-2.0（经典）' },
  { id: 'music-cover', label: 'music-cover（翻唱）' },
]

function MediaPanel({ kind, gatewayUrl, onConfigure }: { kind: Kind; gatewayUrl: string; onConfigure: () => void }) {
  const item = config[kind]
  const Icon = item.icon
  const [model, setModel] = useState(item.model)
  const [prompt, setPrompt] = useState('')
  const [secondary, setSecondary] = useState('')
  const [instrumental, setInstrumental] = useState(false)
  const [aspectRatio, setAspectRatio] = useState('16:9')
  const [result, setResult] = useState<unknown>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [musicRequest, setMusicRequest] = useState<{ model: string; prompt: string; lyrics?: string; is_instrumental?: boolean; referenceFileId?: string; run_id?: string } | null>(null)
  const [referenceFileId, setReferenceFileId] = useState('')
  const [referenceFile, setReferenceFile] = useState<File | null>(null)
  const [uploadingRef, setUploadingRef] = useState(false)
  const addRun = useConsoleStore((state) => state.addRun)
  const finishRun = useConsoleStore((state) => state.finishRun)
  const updateRunProgress = useConsoleStore((state) => state.updateRunProgress)
  const setRunResult = useConsoleStore((state) => state.setRunResult)
  const setRunError = useConsoleStore((state) => state.setRunError)

  // 上传参考音频 → 获取 file_id
  const handleUploadRef = async () => {
    if (!referenceFile) return
    setUploadingRef(true)
    setError('')
    try {
      const result: any = await uploadFile(referenceFile, 'voice_clone')
      // 后端已规范化返回 { id, filename, ... }；同时兜底 MiniMax 原始格式 { file: { file_id } }
      const fileId = result?.id || result?.file_id || result?.file?.file_id || result?.data?.file_id || ''
      if (!fileId) throw new Error('上传成功但未获取到 file_id，响应：' + JSON.stringify(result))
      setReferenceFileId(fileId)
      setReferenceFile(null)
    } catch (caught) {
      setError(getErrorMessage(caught))
    } finally {
      setUploadingRef(false)
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!prompt.trim()) return
    const id = uuid()
    setLoading(true)
    setError('')
    setResult(undefined)
    addRun({ id, capability: kind as CapabilityId, label: `${item.title} · ${model}`, status: 'running', startedAt: Date.now() })

    try {
      if (kind === 'music') {
        // 音乐：交给 StreamingMusicPanel 处理，参数透传
        setMusicRequest({
          model,
          prompt: prompt.trim(),
          lyrics: secondary.trim() || undefined,
          is_instrumental: instrumental,
          referenceFileId: referenceFileId || undefined,
          run_id: id,  // 后端据此更新任务状态，断连也不会 stuck
        })
      } else {
        // 图片/视频：同步提交
        const value = kind === 'image'
          ? await generateImage({ model, prompt: prompt.trim(), aspectRatio, subjectReferenceFileId: secondary.trim() || undefined })
          : await generateVideo({ model, prompt: prompt.trim(), resolution: '1080P', firstFrameFileId: secondary.trim() || undefined })
        setResult(value)
        // 将同步结果存入 run state
        const mediaUrl = (value as any)?.audioUrl || (value as any)?.imageUrl || (value as any)?.videoUrl
        const fullUrl = resolveMediaUrl(mediaUrl)
        const runResult: Record<string, string | undefined> = {}
        if (fullUrl) {
          if (mediaUrl?.includes('.mp3') || mediaUrl?.includes('audio')) runResult.audioUrl = fullUrl
          else if (mediaUrl?.includes('.mp4') || mediaUrl?.includes('video')) runResult.videoUrl = fullUrl
          else runResult.imageUrl = fullUrl
        }
        // 保存 MiniMax task_id 以便在 Jobs 面板中查询最新状态
        const taskId = (value as any)?.task_id || (value as any)?.taskId
        if (taskId) runResult.taskId = taskId
        if (Object.keys(runResult).length) setRunResult(id, runResult as any)
        finishRun(id, 'succeeded')
        setLoading(false)
      }
    } catch (caught) {
      setError(getErrorMessage(caught))
      setLoading(false)
      setRunError(id, getErrorMessage(caught))
      finishRun(id, 'failed')
    }
  }

  // 当前活动 run id（用于流式回调）
  const [activeRunId, setActiveRunId] = useState<string | null>(null)

  // 同步 musicRequest 与 runId
  useEffect(() => {
    if (musicRequest) {
      // 找到最新加入的 music run 作为关联
      const runs = useConsoleStore.getState().runs
      const latest = runs.find((r) => r.capability === 'music' && r.status === 'running')
      if (latest) setActiveRunId(latest.id)
    }
  }, [musicRequest])

  return (
    <CapabilityForm title={item.title} subtitle={item.subtitle} gatewayUrl={gatewayUrl} onConfigure={onConfigure}>
      <form onSubmit={submit} className="space-y-5">
        {/* 模型选择 */}
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="模型">
            {kind === 'music' ? (
              <Select value={model} onChange={(e) => setModel(e.target.value)}>
                {MUSIC_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </Select>
            ) : (
              <Input value={model} onChange={(e) => setModel(e.target.value)} />
            )}
          </Field>
          {kind === 'image' ? (
            <Field label="画面比例">
              <Select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
                <option>1:1</option><option>16:9</option><option>9:16</option>
                <option>4:3</option><option>3:4</option>
              </Select>
            </Field>
          ) : kind === 'music' ? (
            <Field label="纯音乐" hint="勾选后无需歌词">
              <label className="flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 cursor-pointer hover:bg-zinc-50">
                <input
                  type="checkbox"
                  checked={instrumental}
                  onChange={(e) => setInstrumental(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-300 text-orange-600 focus:ring-orange-500"
                />
                <span className="text-sm text-zinc-600">生成纯器乐（无人声）</span>
              </label>
            </Field>
          ) : <div />}
        </div>

        {/* Prompt / 风格描述 */}
        <Field label={kind === 'music' ? '风格与创作要求' : 'Prompt'}>
          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="min-h-44"
            placeholder={
              kind === 'music'
                ? '描述曲风、情绪、结构、乐器与演唱方式，例如：中国风 奇幻物语'
                : '描述希望生成的内容'
            }
          />
        </Field>

        {/* 歌词 / 参考 File ID */}
        <Field
          label={kind === 'image' ? '主体参考 File ID' : kind === 'video' ? '首帧 File ID' : '歌词'}
          hint={kind === 'music' && instrumental ? '纯音乐模式无需歌词' : '可选'}
        >
          {kind === 'music' ? (
            <Textarea
              value={secondary}
              onChange={(e) => setSecondary(e.target.value)}
              placeholder={instrumental ? '' : '输入歌词，或留空由 AI 自动生成'}
              disabled={instrumental}
            />
          ) : (
            <Input
              value={secondary}
              onChange={(e) => setSecondary(e.target.value)}
              placeholder="先在 Files 上传，再填入网关返回的 File ID"
            />
          )}
        </Field>

        {/* 参考音频（仅音乐模式） */}
        {kind === 'music' && (
          <div className="space-y-2">
            {referenceFileId ? (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
                <span className="flex-1 truncate font-mono text-xs text-emerald-700">✅ 已上传: {referenceFileId}</span>
                <button
                  type="button"
                  onClick={() => { setReferenceFileId(''); setReferenceFile(null) }}
                  className="rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-100"
                >清除</button>
              </div>
            ) : (
              <FileUpload
                accept="audio/*"
                selectedFile={referenceFile}
                onSelect={setReferenceFile}
                onClear={() => setReferenceFile(null)}
                uploading={uploadingRef}
                label="参考音频"
                hint="上传一段音频作为旋律参考"
              />
            )}
            {!referenceFileId && referenceFile && !uploadingRef && (
              <button
                type="button"
                onClick={handleUploadRef}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-600"
              >上传参考音频</button>
            )}
          </div>
        )}

        {error ? <ErrorNotice message={error} /> : null}
        {loading && !musicRequest ? <LoadingNotice message="正在准备生成…" /> : null}

        <PrimaryButton type="submit" disabled={loading || !prompt.trim()}>
          <Icon className="h-4 w-4" />创建任务
        </PrimaryButton>
      </form>

      {/* 流式音乐结果（提交后挂载，key=activeRunId 确保新任务重建组件） */}
      {kind === 'music' && musicRequest && activeRunId ? (
        <StreamingMusicPanel
          key={activeRunId}
          request={musicRequest}
          onProgress={(bytes, chunks) => {
            updateRunProgress(activeRunId, {
              receivedBytes: bytes,
              chunks,
              startedAt: Date.now(),
            })
          }}
          onComplete={(result) => {
            setLoading(false)
            setRunResult(activeRunId, {
              audioUrl: result.audioUrl,
              lyrics: result.lyrics,
              durationMs: result.durationMs,
              totalSize: result.totalSize,
              trace_id: result.trace_id,
              model,
              prompt: prompt.trim(),
              referenceFileId: referenceFileId || undefined,
            })
            finishRun(activeRunId, 'succeeded')
          }}
          onError={(message) => {
            setError(message)
            setLoading(false)
            setRunError(activeRunId, message)
            finishRun(activeRunId, 'failed')
          }}
        />
      ) : null}

      {/* 非流式结果（图片/视频） */}
      {kind !== 'music' ? <ResultPanel value={result} title="生成任务响应" mediaType={kind} /> : null}
    </CapabilityForm>
  )
}

export const ImagePanel = (props: { gatewayUrl: string; onConfigure: () => void }) => <MediaPanel kind="image" {...props} />
export const VideoPanel = (props: { gatewayUrl: string; onConfigure: () => void }) => <MediaPanel kind="video" {...props} />
export const MusicPanel = (props: { gatewayUrl: string; onConfigure: () => void }) => <MediaPanel kind="music" {...props} />