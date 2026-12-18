'use client'

import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Cloud, Download, ExternalLink, FileAudio, RefreshCw, X } from 'lucide-react'
import { getJob } from '@/shared/api/domains/jobs'
import { getFileDetail } from '@/shared/api/domains/files'
import { loadRuns } from '@/shared/api/domains/persistence'
import type { RunRow } from '@/shared/api/domains/persistence'
import { getErrorMessage } from '@/shared/lib/errors'
import { CapabilityForm } from '@/features/speech/speech-panel'
import { SecondaryButton } from '@/components/ui/form-controls'
import { ErrorNotice, LoadingNotice } from '@/components/ui/status'

// ── 样式常量 ──────────────────────────────────────────────────────

const CATEGORIES = [
  { key: '', label: '全部' },
  { key: 'text', label: '文本' },
  { key: 'image', label: '图片' },
  { key: 'video', label: '视频' },
  { key: 'speech', label: '语音' },
  { key: 'music', label: '音乐' },
  { key: 'voice', label: '语音克隆' },
  { key: 'files', label: '文件' },
] as const

const statusBadge: Record<string, string> = {
  queued: 'bg-zinc-100 text-zinc-600',
  running: 'bg-orange-50 text-orange-700',
  succeeded: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-red-50 text-red-700',
  cancelled: 'bg-zinc-100 text-zinc-500',
}

/** MiniMax 原始状态 → 前端标准状态 */
function normalizeStatus(s: unknown): string {
  if (typeof s !== 'string') return 'unknown'
  const lower = s.toLowerCase()
  if (['success', 'succeeded'].includes(lower)) return 'succeeded'
  if (['fail', 'failed', 'expired'].includes(lower)) return 'failed'
  if (['canceled', 'cancelled'].includes(lower)) return 'cancelled'
  if (['queue', 'queued'].includes(lower)) return 'queued'
  if (['preparing', 'processing', 'run', 'running', 'started'].includes(lower)) return 'running'
  return 'running'
}

// ── JSON 预览组件（可折叠） ──────────────────────────────────────────

function JsonBlock({ label, data, defaultOpen }: { label: string; data: unknown; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen ?? false)
  const text = JSON.stringify(data, null, 2)
  return (
    <div className="rounded-xl border border-zinc-200 bg-white">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-3 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {label}
        <span className="ml-auto font-mono text-zinc-400">{text.length} 字符</span>
      </button>
      {open ? (
        <pre className="max-h-96 overflow-auto border-t border-zinc-100 p-3 font-mono text-[11px] leading-relaxed text-zinc-700">
          {text}
        </pre>
      ) : null}
    </div>
  )
}

// ── 缩略值渲染 ──────────────────────────────────────────────────────

function MetaRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 text-xs">
      <dt className="w-24 shrink-0 font-medium text-zinc-500">{label}</dt>
      <dd className="text-zinc-800">{children}</dd>
    </div>
  )
}

// ── 弹窗组件 ────────────────────────────────────────────────────────

function DetailModal({
  run,
  onClose,
}: {
  run: RunRow
  onClose: () => void
}) {
  const [mmLoading, setMmLoading] = useState(false)
  const [mmError, setMmError] = useState('')
  const [mmResp, setMmResp] = useState<Record<string, unknown> | null>(null)
  const [fileLoading, setFileLoading] = useState(false)
  const [fileError, setFileError] = useState('')
  const [fileResp, setFileResp] = useState<Record<string, unknown> | null>(null)

  const queryMiniMax = async () => {
    setMmLoading(true)
    setMmError('')
    setMmResp(null)
    setFileResp(null)
    setFileError('')

    let taskId = ''
    if (run.result) {
      try {
        const parsed = JSON.parse(run.result) as Record<string, unknown>
        if (parsed.taskId && typeof parsed.taskId === 'string') taskId = parsed.taskId
      } catch { /* ignore */ }
    }

    if (!taskId) {
      setMmError('该记录没有关联的 MiniMax task_id（仅视频/异步长文本语音支持）')
      setMmLoading(false)
      return
    }

    try {
      const value = await getJob(taskId)
      setMmResp(value as Record<string, unknown>)
    } catch (caught) {
      setMmError(getErrorMessage(caught))
    } finally {
      setMmLoading(false)
    }
  }

  const queryFile = async (fileId: string) => {
    setFileLoading(true)
    setFileError('')
    setFileResp(null)
    try {
      const value = await getFileDetail(fileId)
      setFileResp(value)
    } catch (caught) {
      setFileError(getErrorMessage(caught))
    } finally {
      setFileLoading(false)
    }
  }

  const extractFileId = (resp: Record<string, unknown>): string | null => {
    if (resp.file_id && typeof resp.file_id === 'string') return resp.file_id
    if (resp.file_id && typeof resp.file_id === 'number') return String(resp.file_id)
    if (resp.file && typeof resp.file === 'object') {
      const f = resp.file as Record<string, unknown>
      if (f.file_id && typeof f.file_id === 'string') return f.file_id
    }
    return null
  }

  const downloadedLabel: Record<string, string> = {
    text: '文本', image: '图片', video: '视频',
    speech: '语音', voice: '语音克隆', music: '音乐', files: '文件',
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 pt-12 backdrop-blur-sm" onClick={onClose}>
      <div
        className="relative mb-12 w-full max-w-2xl rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题栏 */}
        <div className="mb-5 flex items-center justify-between">
          <h3 className="text-base font-semibold text-zinc-800">任务详情</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-600">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 基本信息 */}
        <dl className="mb-4 space-y-1.5">
          <MetaRow label="ID">{run.id}</MetaRow>
          <MetaRow label="名称">{run.label}</MetaRow>
          <MetaRow label="能力">{downloadedLabel[run.capability] || run.capability}</MetaRow>
          <MetaRow label="本地状态">
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${statusBadge[run.status]}`}>
              {run.status}
            </span>
          </MetaRow>
          <MetaRow label="开始时间">{new Date(run.started_at * 1000).toLocaleString()}</MetaRow>
          {run.completed_at ? (
            <MetaRow label="完成时间">{new Date(run.completed_at * 1000).toLocaleString()}</MetaRow>
          ) : null}
        </dl>

        {/* 本地 result JSON */}
        {run.result ? (
          <JsonBlock label="本地结果数据 (result)" data={(() => { try { return JSON.parse(run.result!) } catch { return run.result } })()} defaultOpen />
        ) : null}

        <hr className="my-4 border-zinc-200" />

        {/* ── MiniMax 云端查询 ── */}
        <h4 className="mb-3 text-sm font-semibold text-zinc-800">MiniMax 云端数据</h4>
        <SecondaryButton type="button" onClick={queryMiniMax} disabled={mmLoading} className="mb-3">
          <Cloud className={`h-4 w-4 ${mmLoading ? 'animate-pulse' : ''}`} />
          {mmLoading ? '正在查询 MiniMax…' : '异步查询 MiniMax 最新数据'}
        </SecondaryButton>

        {mmError ? <ErrorNotice message={mmError} /> : null}

        {mmResp ? (
          <div className="space-y-3">
            {/* 状态摘要 */}
            <div className={`rounded-xl border p-3 ${
              normalizeStatus(mmResp.status) === 'succeeded' ? 'border-emerald-200 bg-emerald-50' :
              normalizeStatus(mmResp.status) === 'failed' ? 'border-red-200 bg-red-50' :
              'border-zinc-200 bg-zinc-50'
            }`}>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-zinc-500">MiniMax 状态</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${statusBadge[normalizeStatus(mmResp.status)]}`}>
                  {String(mmResp.status)}
                </span>
              </div>
              <dl className="mt-2 space-y-1">
                {mmResp.task_id ? <MetaRow label="Task ID">{String(mmResp.task_id)}</MetaRow> : null}
                {mmResp.file_id ? <MetaRow label="File ID">{String(mmResp.file_id)}</MetaRow> : null}
                {mmResp.base_resp ? (
                  <MetaRow label="响应码">
                    {JSON.stringify((mmResp.base_resp as Record<string, unknown>).status_code)}
                    {' — '}
                    {String((mmResp.base_resp as Record<string, unknown>).status_msg ?? '')}
                  </MetaRow>
                ) : null}
              </dl>
            </div>

            <JsonBlock label="MiniMax 完整响应" data={mmResp} defaultOpen />

            {/* 文件查询 */}
            {extractFileId(mmResp) ? (
              <div className="rounded-xl border border-purple-100 bg-purple-50 p-3">
                <p className="mb-2 text-xs font-medium text-purple-700">
                  MiniMax 返回了文件 ID（{extractFileId(mmResp)}），可进一步查询文件详情
                </p>
                <SecondaryButton type="button" onClick={() => queryFile(extractFileId(mmResp)!)} disabled={fileLoading}>
                  <FileAudio className={`h-4 w-4 ${fileLoading ? 'animate-pulse' : ''}`} />
                  {fileLoading ? '正在查询文件详情…' : '查询文件详情及下载链接'}
                </SecondaryButton>
                {fileError ? <ErrorNotice message={fileError} /> : null}
                {fileResp ? (
                  <div className="mt-3 space-y-2">
                    <JsonBlock label="文件详情响应" data={fileResp} defaultOpen />
                    {(() => {
                      const downloadUrl =
                        (fileResp as Record<string, unknown>).download_url as string ||
                        ((fileResp as Record<string, unknown>).file as Record<string, unknown>)?.download_url as string ||
                        ((fileResp as Record<string, unknown>).data as Record<string, unknown>)?.download_url as string
                      return downloadUrl ? (
                        <a href={downloadUrl} target="_blank" rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-orange-600"
                        >
                          <Download className="h-4 w-4" />
                          下载文件
                        </a>
                      ) : null
                    })()}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

// ── 主组件 ──────────────────────────────────────────────────────────

export function JobsPanel({ gatewayUrl, onConfigure }: { gatewayUrl: string; onConfigure: () => void }) {
  const [runs, setRuns] = useState<RunRow[]>([])
  const [runsLoading, setRunsLoading] = useState(false)
  const [runsError, setRunsError] = useState('')

  // 筛选 & 弹窗
  const [activeCat, setActiveCat] = useState('')
  const [modalRun, setModalRun] = useState<RunRow | null>(null)

  const loadFromDb = async () => {
    setRunsLoading(true)
    setRunsError('')
    try {
      const rows = await loadRuns()
      setRuns(rows)
    } catch (caught) {
      setRunsError(getErrorMessage(caught))
    } finally {
      setRunsLoading(false)
    }
  }

  useEffect(() => { loadFromDb() }, [])

  const filtered = activeCat ? runs.filter((r) => r.capability === activeCat) : runs

  return (
    <CapabilityForm
      title="Jobs"
      subtitle="查看本地运行记录，可对视频/长文本语音等异步任务查询 MiniMax 最新完整数据。"
      gatewayUrl={gatewayUrl}
      onConfigure={onConfigure}
    >
      {/* ── 顶部栏 ── */}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-zinc-800">运行记录（{filtered.length} 条）</h3>
        <SecondaryButton type="button" onClick={loadFromDb} disabled={runsLoading}>
          <RefreshCw className={`h-4 w-4 ${runsLoading ? 'animate-spin' : ''}`} />
          刷新
        </SecondaryButton>
      </div>

      {runsError ? <ErrorNotice message={runsError} /> : null}
      {runsLoading ? <LoadingNotice message="正在加载本地记录…" /> : null}

      {/* ── 专业筛选器 ── */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {CATEGORIES.map((cat) => {
          const count = cat.key ? runs.filter((r) => r.capability === cat.key).length : runs.length
          const active = activeCat === cat.key
          return (
            <button
              key={cat.key}
              type="button"
              onClick={() => setActiveCat(cat.key)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                active
                  ? 'border-orange-300 bg-orange-50 text-orange-700 shadow-sm'
                  : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:bg-zinc-50'
              }`}
            >
              {cat.label}
              <span className={`rounded px-1 py-0.5 text-[10px] font-semibold ${
                active ? 'bg-orange-200 text-orange-800' : 'bg-zinc-100 text-zinc-500'
              }`}>
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {/* ── 列表 ── */}
      {filtered.length === 0 && !runsLoading ? (
        <div className="mt-4 rounded-2xl border border-dashed border-zinc-200 p-10 text-center text-sm text-zinc-400">
          本地暂无运行记录，请先在对应功能中创建任务。
        </div>
      ) : (
        <div className="mt-3 space-y-1">
          {filtered.map((run) => {
            let hasTaskId = false
            if (run.result) {
              try { hasTaskId = !!(JSON.parse(run.result) as Record<string, unknown>).taskId } catch { /* ignore */ }
            }
            const started = new Date(run.started_at * 1000).toLocaleString()
            return (
              <button
                key={run.id}
                type="button"
                onClick={() => setModalRun(run)}
                className="flex w-full items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-left transition hover:border-zinc-300 hover:bg-zinc-50"
              >
                {/* 能力色标 */}
                <span className={`h-2 w-2 shrink-0 rounded-full ${
                  run.capability === 'video' ? 'bg-violet-400' :
                  run.capability === 'speech' ? 'bg-sky-400' :
                  run.capability === 'music' ? 'bg-pink-400' :
                  run.capability === 'image' ? 'bg-amber-400' :
                  run.capability === 'voice' ? 'bg-teal-400' :
                  run.capability === 'text' ? 'bg-blue-400' :
                  'bg-zinc-300'
                }`} />

                {/* 名称 + 能力 */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-medium text-zinc-900">{run.label}</span>
                    <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase ${statusBadge[run.status]}`}>
                      {run.status}
                    </span>
                  </div>
                  <p className="truncate text-[10px] text-zinc-400">{started}</p>
                </div>

                {/* 可查询标记 */}
                {hasTaskId ? (
                  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-orange-100 px-1.5 py-0.5 text-[9px] font-medium text-orange-700">
                    <ExternalLink className="h-2.5 w-2.5" />
                    可查
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      )}

      {/* ── 弹窗 ── */}
      {modalRun ? <DetailModal run={modalRun} onClose={() => setModalRun(null)} /> : null}
    </CapabilityForm>
  )
}
