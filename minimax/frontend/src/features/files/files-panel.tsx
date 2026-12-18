'use client'

import { FormEvent, useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Database, ExternalLink, FileAudio, FileImage, FileText, FileUp, Film, RefreshCw, Trash2, X } from 'lucide-react'
import { deleteResource, listResources, listFiles, removeFile, uploadFile } from '@/shared/api/domains/files'
import type { ResourceRow } from '@/shared/api/domains/files'
import { getErrorMessage } from '@/shared/lib/errors'
import { CapabilityForm } from '@/features/speech/speech-panel'
import { Field, PrimaryButton, SecondaryButton } from '@/components/ui/form-controls'
import { FileUpload } from '@/components/ui/file-upload'
import { ErrorNotice, LoadingNotice } from '@/components/ui/status'

const PURPOSE_OPTIONS = [
  { value: 'retrieval', label: 'retrieval — 知识库检索' },
  { value: 'voice_clone', label: 'voice_clone — 音色复刻' },
  { value: 'prompt_audio', label: 'prompt_audio — 提示音色' },
  { value: 't2a_async_input', label: 't2a_async_input — 异步 TTS 文本' },
  { value: 'video_understanding', label: 'video_understanding — 视频理解' },
  { value: 'assistants', label: 'assistants — 助手文件' },
  { value: 'fine-tune', label: 'fine-tune — 模型微调' },
]

const CATEGORY_TABS = [
  { key: '', label: '全部', icon: Database },
  { key: 'audio', label: '音频', icon: FileAudio },
  { key: 'video', label: '视频', icon: Film },
  { key: 'image', label: '图片', icon: FileImage },
  { key: 'document', label: '文档', icon: FileText },
] as const

const SOURCE_LABELS: Record<string, string> = {
  upload: '上传文件', music: '音乐生成', speech: '语音合成',
  video: '视频生成', image: '图片生成', voice_clone: '音色克隆', tts: 'TTS 音频',
}

function fmtBytes(n: number | null | undefined): string {
  if (!n || n <= 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1048576).toFixed(1)} MB`
}

function fmtTime(ts: number | null | undefined): string {
  if (!ts) return '—'
  return new Date(ts * 1000).toLocaleString()
}

// ── JSON 折叠块 ──────────────────────────────────────────────────────

function JsonBlock({ label, data }: { label: string; data: unknown }) {
  const [open, setOpen] = useState(false)
  const text = JSON.stringify(data, null, 2)
  return (
    <div className="rounded-xl border border-zinc-200 bg-white">
      <button type="button" onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-3 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50">
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {label}
        <span className="ml-auto font-mono text-zinc-400">{text.length} 字符</span>
      </button>
      {open ? <pre className="max-h-72 overflow-auto border-t border-zinc-100 p-3 font-mono text-[11px] leading-relaxed text-zinc-700">{text}</pre> : null}
    </div>
  )
}

// ── 详情弹窗 ──────────────────────────────────────────────────────────

function DetailModal({ res, onClose }: { res: ResourceRow; onClose: () => void }) {
  let parsedMeta: unknown = null
  try { if (res.metadata) parsedMeta = JSON.parse(res.metadata) } catch { parsedMeta = res.metadata }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 pt-12 backdrop-blur-sm" onClick={onClose}>
      <div className="relative mb-12 w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        {/* 标题 */}
        <div className="mb-5 flex items-center justify-between">
          <h3 className="text-base font-semibold text-zinc-800">资源详情</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-600">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 信息行 */}
        <dl className="space-y-1.5 text-xs">
          <div className="flex gap-3"><dt className="w-22 shrink-0 font-medium text-zinc-500">文件名</dt><dd className="break-all text-zinc-800">{res.filename || '—'}</dd></div>
          <div className="flex gap-3"><dt className="w-22 shrink-0 font-medium text-zinc-500">来源</dt><dd className="text-zinc-800">{SOURCE_LABELS[res.source] || res.source}</dd></div>
          <div className="flex gap-3"><dt className="w-22 shrink-0 font-medium text-zinc-500">分类</dt><dd className="capitalize text-zinc-800">{res.category}</dd></div>
          <div className="flex gap-3"><dt className="w-22 shrink-0 font-medium text-zinc-500">大小</dt><dd className="text-zinc-800">{fmtBytes(res.size) || '—'}</dd></div>
          <div className="flex gap-3"><dt className="w-22 shrink-0 font-medium text-zinc-500">MIME</dt><dd className="break-all text-zinc-800">{res.mime_type || '—'}</dd></div>
          <div className="flex gap-3"><dt className="w-22 shrink-0 font-medium text-zinc-500">File ID</dt><dd className="break-all font-mono text-zinc-800">{res.file_id || '—'}</dd></div>
          {res.run_id ? <div className="flex gap-3"><dt className="w-22 shrink-0 font-medium text-zinc-500">关联 Run</dt><dd className="break-all font-mono text-zinc-800">{res.run_id}</dd></div> : null}
          {res.local_path ? <div className="flex gap-3"><dt className="w-22 shrink-0 font-medium text-zinc-500">本地路径</dt><dd className="break-all font-mono text-[10px] text-zinc-800">{res.local_path}</dd></div> : null}
          {res.remote_url ? (
            <div className="flex gap-3">
              <dt className="w-22 shrink-0 font-medium text-zinc-500">远程 URL</dt>
              <dd className="min-w-0 break-all">
                <a href={res.remote_url} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[10px] text-orange-600 underline hover:text-orange-800">
                  {res.remote_url.slice(0, 60)}… <ExternalLink className="h-3 w-3" />
                </a>
              </dd>
            </div>
          ) : null}
          <div className="flex gap-3"><dt className="w-22 shrink-0 font-medium text-zinc-500">创建时间</dt><dd className="text-zinc-800">{fmtTime(res.created_at)}</dd></div>
          <div className="flex gap-3"><dt className="w-22 shrink-0 font-medium text-zinc-500">更新时间</dt><dd className="text-zinc-800">{fmtTime(res.updated_at)}</dd></div>
          <div className="flex gap-3"><dt className="w-22 shrink-0 font-medium text-zinc-500">资源 ID</dt><dd className="break-all font-mono text-zinc-400 text-[10px]">{res.id}</dd></div>
        </dl>

        {parsedMeta ? <div className="mt-4"><JsonBlock label="元数据 (metadata)" data={parsedMeta} /></div> : null}
      </div>
    </div>
  )
}

// ── 主组件 ────────────────────────────────────────────────────────────

export function FilesPanel({ gatewayUrl, onConfigure }: { gatewayUrl: string; onConfigure: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [purpose, setPurpose] = useState('retrieval')
  const [uploading, setUploading] = useState(false)
  const [resources, setResources] = useState<ResourceRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [activeCategory, setActiveCategory] = useState('')
  const [modalRes, setModalRes] = useState<ResourceRow | null>(null)

  const loadResources = async () => {
    setLoading(true)
    setError('')
    try {
      const value = await listResources({ category: activeCategory || undefined, limit: 500 })
      setResources(value.items)
      setTotal(value.total)
    } catch (caught) {
      setError(getErrorMessage(caught))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadResources() }, [activeCategory])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!file) return
    setUploading(true)
    setError('')
    try {
      await uploadFile(file, purpose.trim() || 'retrieval')
      setFile(null)
      await loadResources()
    } catch (caught) {
      setError(getErrorMessage(caught))
    } finally {
      setUploading(false)
    }
  }

  const removeResource = async (res: ResourceRow) => {
    setLoading(true)
    setError('')
    try {
      if (res.source === 'upload' && res.file_id) {
        await removeFile(res.file_id).catch(() => {})
      }
      await deleteResource(res.id)
      setResources((prev) => prev.filter((r) => r.id !== res.id))
    } catch (caught) {
      setError(getErrorMessage(caught))
    } finally {
      setLoading(false)
    }
  }

  // 表头定义：label / min-width / class
  const COLS = [
    { key: 'file', label: '文件', cls: 'min-w-0 flex-1' },
    { key: 'source', label: '来源', cls: 'w-[76px]' },
    { key: 'created', label: '创建时间', cls: 'w-[140px] hidden sm:block' },
    { key: 'updated', label: '更新时间', cls: 'w-[140px] hidden md:block' },
    { key: 'size', label: '大小', cls: 'w-[64px] text-right' },
    { key: 'action', label: '', cls: 'w-[36px] text-right' },
  ] as const

  return (
    <CapabilityForm title="Files" subtitle="管理所有上传和生成的音频、视频、图片、文档等资源。" gatewayUrl={gatewayUrl} onConfigure={onConfigure}>
      {/* 上传表单 */}
      <form onSubmit={submit} className="space-y-4 rounded-2xl border border-zinc-200 bg-zinc-50 p-4">
        <FileUpload
          accept=".pdf,.docx,.txt,.jsonl,.mp3,.wav,.m4a,.mp4"
          selectedFile={file}
          onSelect={setFile}
          onClear={() => setFile(null)}
          uploading={uploading}
          label="选择文件"
          hint="支持 PDF、DOCX、TXT、JSONL、音频、视频 — 上传后自动记录到资源库"
          showPreview={false}
        />
        <div className="flex items-end gap-3">
          <Field label="文件用途">
            <select value={purpose} onChange={(e) => setPurpose(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm text-zinc-900 outline-none transition focus:border-orange-400 focus:ring-4 focus:ring-orange-100">
              {PURPOSE_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
            </select>
          </Field>
          <PrimaryButton type="submit" className="shrink-0" disabled={!file || uploading}>
            <FileUp className="h-4 w-4" />上传
          </PrimaryButton>
        </div>
      </form>

      {/* 标题栏 */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-zinc-800">资源总览（{total} 项）</h3>
        <SecondaryButton type="button" onClick={loadResources} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />刷新
        </SecondaryButton>
      </div>

      {/* 分类标签 */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {CATEGORY_TABS.map((tab) => {
          const active = activeCategory === tab.key
          return (
            <button key={tab.key} type="button" onClick={() => setActiveCategory(tab.key)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                active ? 'border-orange-300 bg-orange-50 text-orange-700 shadow-sm' : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:bg-zinc-50'
              }`}>
              <tab.icon className="h-3.5 w-3.5" />{tab.label}
            </button>
          )
        })}
      </div>

      {error ? <ErrorNotice message={error} /> : null}
      {loading ? <LoadingNotice message="正在加载资源…" /> : null}

      {/* 表格 */}
      {!loading && resources.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-dashed border-zinc-200 p-10 text-center text-sm text-zinc-400">
          暂无资源记录。使用上方表单上传文件，或先在 Text / Image / Video / Speech / Music 功能中生成内容，系统会自动记录。
        </div>
      ) : (
        <div className="mt-3 overflow-hidden rounded-2xl border border-zinc-200">
          {/* 表头 */}
          <div className="flex items-center gap-2 bg-zinc-50 px-3 py-2 text-[11px] font-semibold text-zinc-500">
            {COLS.map((col) => <span key={col.key} className={col.cls}>{col.label}</span>)}
          </div>
          {resources.map((res) => (
            <div key={res.id}
              onClick={() => setModalRes(res)}
              className="flex cursor-pointer items-center gap-2 border-t border-zinc-100 px-3 py-2 text-xs transition hover:bg-zinc-50"
            >
              {/* 文件 */}
              <div className="min-w-0 flex flex-1 items-center gap-1.5">
                {res.category === 'audio' ? <FileAudio className="h-3 w-3 shrink-0 text-pink-500" /> :
                 res.category === 'video' ? <Film className="h-3 w-3 shrink-0 text-violet-500" /> :
                 res.category === 'image' ? <FileImage className="h-3 w-3 shrink-0 text-amber-500" /> :
                 <FileText className="h-3 w-3 shrink-0 text-blue-500" />}
                <span className="truncate text-zinc-800"
                  title={`${res.filename || res.file_id || res.id.slice(0, 8)}`}>
                  {res.filename || res.file_id || res.id.slice(0, 8)}
                </span>
              </div>

              {/* 来源 */}
              <span className="w-[76px] truncate text-zinc-400" title={SOURCE_LABELS[res.source] || res.source}>
                {SOURCE_LABELS[res.source] || res.source}
              </span>

              {/* 创建时间 */}
              <span className="hidden w-[140px] truncate text-zinc-400 sm:block" title={fmtTime(res.created_at)}>
                {fmtTime(res.created_at)}
              </span>

              {/* 更新时间 */}
              <span className="hidden w-[140px] truncate text-zinc-400 md:block" title={fmtTime(res.updated_at)}>
                {fmtTime(res.updated_at)}
              </span>

              {/* 大小 */}
              <span className="w-[64px] truncate text-right text-zinc-400">
                {fmtBytes(res.size)}
              </span>

              {/* 删除 */}
              <div className="w-[36px] text-right">
                <button type="button" onClick={(e) => { e.stopPropagation(); removeResource(res) }}
                  className="rounded-md p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                  aria-label={`删除 ${res.filename || res.id}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 详情弹窗 */}
      {modalRes ? <DetailModal res={modalRes} onClose={() => setModalRes(null)} /> : null}
    </CapabilityForm>
  )
}
