'use client'

import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { Activity, CheckCircle2, Clock, FileText, Hash, ImageIcon, Loader2, Music2, X, XCircle, Ban } from 'lucide-react'
import { useConsoleStore, type RunState } from '@/state/console-store'
import { resolveMediaUrl } from '@/shared/api/domains/media'

const statusLabel: Record<RunState['status'], string> = {
  running: '运行中',
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
}

const statusIcon: Record<RunState['status'], ReactNode> = {
  running: <Loader2 className="h-4 w-4 animate-spin text-orange-500" />,
  succeeded: <CheckCircle2 className="h-4 w-4 text-emerald-500" />,
  failed: <XCircle className="h-4 w-4 text-red-500" />,
  cancelled: <Ban className="h-4 w-4 text-zinc-400" />,
}

const statusColor: Record<RunState['status'], string> = {
  running: 'text-orange-600 bg-orange-50 border-orange-200',
  succeeded: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  failed: 'text-red-700 bg-red-50 border-red-200',
  cancelled: 'text-zinc-600 bg-zinc-50 border-zinc-200',
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function formatDuration(ms: number): string {
  const sec = Math.floor(ms / 1000)
  if (sec < 60) return `${sec} 秒`
  const min = Math.floor(sec / 60)
  const remainSec = sec % 60
  return `${min} 分 ${remainSec} 秒`
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', { hour12: false })
}

/** 实时更新的当前时间（每秒 tick），用于运行中任务的计时 */
function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState<number>(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

/** 进度可视化组件 */
function ProgressBlock({ run }: { run: RunState }) {
  const now = useNow()
  const isRunning = run.status === 'running'
  const elapsed = (run.completedAt ?? now) - run.startedAt
  const progress = run.progress

  if (run.capability === 'music' && progress) {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-zinc-500">
          <span>已接收音频数据</span>
          <span className="font-mono font-medium text-zinc-700">{formatBytes(progress.receivedBytes)}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              isRunning ? 'bg-orange-500 animate-pulse' : 'bg-emerald-500'
            }`}
            style={{ width: isRunning ? '70%' : '100%' }}
          />
        </div>
        <div className="flex items-center justify-between text-[10px] text-zinc-400">
          <span>音频块数：{progress.chunks}</span>
          <span>已耗时：{formatDuration(elapsed)}</span>
        </div>
      </div>
    )
  }

  return (
    <div className="flex items-center justify-between text-xs text-zinc-500">
      <span>已耗时</span>
      <span className="font-mono font-medium text-zinc-700">{formatDuration(elapsed)}</span>
    </div>
  )
}

/** 结果区（音频/图片/视频） */
function ResultBlock({ run }: { run: RunState }) {
  const { result, error, capability } = run
  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-800">
        <p className="font-semibold">错误信息</p>
        <p className="mt-1 font-mono">{error}</p>
      </div>
    )
  }
  if (!result && run.status !== 'running') {
    return <p className="text-xs text-zinc-400">该任务未保留结果数据</p>
  }
  if (!result) return null
  const audioUrl = resolveMediaUrl(result.audioUrl)
  return (
    <div className="space-y-3">
      {audioUrl ? (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
          <p className="mb-2 flex items-center gap-1 text-xs font-semibold text-zinc-600">
            <Music2 className="h-3.5 w-3.5" />生成结果 · 音频
          </p>
          <audio controls src={audioUrl} className="w-full" />
          {result.durationMs ? (
            <p className="mt-1 text-[10px] text-zinc-400">时长：{formatDuration(result.durationMs)}</p>
          ) : null}
        </div>
      ) : null}
      {result.imageUrl ? (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
          <p className="mb-2 text-xs font-semibold text-zinc-600">生成结果 · 图像</p>
          <img src={result.imageUrl} alt="生成结果" className="max-h-64 w-full rounded-lg object-contain" />
        </div>
      ) : null}
      {result.videoUrl ? (
        <div className="rounded-xl border border-zinc-200 bg-zinc-950 p-3">
          <video controls src={result.videoUrl} className="max-h-64 w-full rounded-lg" />
        </div>
      ) : null}
      {result.lyrics ? (
        <details className="rounded-xl border border-zinc-200 p-3">
          <summary className="cursor-pointer text-xs font-semibold text-zinc-600 select-none">📝 查看歌词</summary>
          <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-5 text-zinc-600">{result.lyrics}</pre>
        </details>
      ) : null}
      {result.summary ? <p className="text-xs text-zinc-500">{result.summary}</p> : null}
      {capability === 'music' && !result.audioUrl && !result.lyrics ? (
        <p className="text-xs text-zinc-400">结果已生成，但未保留媒体 URL（仅同步模式）。</p>
      ) : null}
    </div>
  )
}

/** 单个元数据行 */
function MetaRow({
  icon,
  label,
  value,
  collapsible,
}: {
  icon: ReactNode
  label: string
  value: string
  collapsible?: boolean
}) {
  const inner = (
    <div className="flex items-start gap-1.5">
      <span className="mt-0.5 shrink-0 text-zinc-400">{icon}</span>
      <span className="min-w-0">
        <span className="font-medium text-zinc-500">{label}：</span>
        <span className="text-zinc-700 break-all">{value}</span>
      </span>
    </div>
  )
  if (!collapsible) return inner
  return (
    <details>
      <summary className="cursor-pointer text-zinc-500 select-none">
        <span className="font-medium">{label}</span>
      </summary>
      <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap rounded bg-white p-2 font-mono text-[10px] leading-5 text-zinc-700">
        {value}
      </pre>
    </details>
  )
}

export function RunDetailModal() {
  const selectedRunId = useConsoleStore((state) => state.selectedRunId)
  const runs = useConsoleStore((state) => state.runs)
  const setSelectedRun = useConsoleStore((state) => state.setSelectedRun)
  const run = runs.find((r) => r.id === selectedRunId) ?? null

  if (!run) return null

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="run-detail-title"
      onClick={() => setSelectedRun(null)}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-3xl border border-white/60 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题区 */}
        <div className="flex items-start justify-between gap-4 border-b border-zinc-100 px-6 py-4">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-orange-50 text-orange-600">
              <Activity className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 id="run-detail-title" className="truncate font-semibold text-zinc-950">{run.label}</h2>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500">
                {statusIcon[run.status]}
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusColor[run.status]}`}>
                  {statusLabel[run.status]}
                </span>
                <span>·</span>
                <span className="font-mono text-[10px]">{run.id.slice(0, 8)}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelectedRun(null)}
            className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            aria-label="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 详情区 */}
        <div className="space-y-5 p-6">
          {/* 基本信息 */}
          <dl className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <dt className="text-zinc-400">能力类型</dt>
              <dd className="mt-0.5 font-medium text-zinc-700">{run.capability}</dd>
            </div>
            <div>
              <dt className="text-zinc-400">开始时间</dt>
              <dd className="mt-0.5 font-mono text-zinc-700">{formatTime(run.startedAt)}</dd>
            </div>
            {run.completedAt ? (
              <div>
                <dt className="text-zinc-400">完成时间</dt>
                <dd className="mt-0.5 font-mono text-zinc-700">{formatTime(run.completedAt)}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-zinc-400">总耗时</dt>
              <dd className="mt-0.5 font-mono font-medium text-zinc-700">
                {formatDuration((run.completedAt ?? Date.now()) - run.startedAt)}
              </dd>
            </div>
          </dl>

          {/* ── 元数据详情（仅音乐 & 有 result 时展示） ── */}
          {run.capability === 'music' && run.result && (
            <section>
              <p className="mb-2 flex items-center gap-1 text-xs font-semibold text-zinc-700">
                <FileText className="h-3.5 w-3.5" />详情
              </p>
              <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-[11px] leading-5">
                {run.result.model && (
                  <MetaRow icon={<Music2 className="h-3 w-3" />} label="模型" value={run.result.model} />
                )}
                {run.result.prompt && (
                  <MetaRow
                    icon={<FileText className="h-3 w-3" />}
                    label="提示词"
                    value={run.result.prompt}
                    collapsible
                  />
                )}
                {run.result.referenceFileId && (
                  <MetaRow icon={<Hash className="h-3 w-3" />} label="参考文件 ID" value={run.result.referenceFileId} />
                )}
                {run.result.trace_id && (
                  <MetaRow icon={<Hash className="h-3 w-3" />} label="Trace ID" value={run.result.trace_id} />
                )}
                {run.result.totalSize && (
                  <MetaRow icon={<Clock className="h-3 w-3" />} label="文件大小" value={formatBytes(run.result.totalSize)} />
                )}
              </div>
            </section>
          )}

          {/* 进度区 */}
          <section>
            <p className="mb-2 flex items-center gap-1 text-xs font-semibold text-zinc-700">
              <Clock className="h-3.5 w-3.5" />进度
            </p>
            <ProgressBlock run={run} />
          </section>

          {/* 结果区 */}
          <section>
            <p className="mb-2 text-xs font-semibold text-zinc-700">结果</p>
            <ResultBlock run={run} />
          </section>
        </div>

        {/* 底部 */}
        <div className="flex justify-end border-t border-zinc-100 bg-zinc-50/50 px-6 py-3">
          <button
            type="button"
            onClick={() => setSelectedRun(null)}
            className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
