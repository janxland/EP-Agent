'use client'

import { FormEvent, useCallback, useEffect, useState } from 'react'
import { Check, CheckCircle2, Mic2, Play, Upload, X } from 'lucide-react'
import { uploadFile } from '@/shared/api/domains/files'
import { createVoiceClone } from '@/shared/api/domains/voice'
import { synthesizeSpeech } from '@/shared/api/domains/speech'
import {
  createVoiceVersion,
  deleteVoiceVersion,
  listVoiceVersions,
  updateVoiceVersion,
  type VoiceVersion,
} from '@/shared/api/domains/versions'
import { getErrorMessage } from '@/shared/lib/errors'
import { uuid } from '@/lib/uuid'
import { useConsoleStore } from '@/state/console-store'
import { CapabilityForm } from '@/features/speech/speech-panel'
import { Field, Input, PrimaryButton, Textarea } from '@/components/ui/form-controls'
import { FileUpload } from '@/components/ui/file-upload'
import { ErrorNotice, LoadingNotice, SuccessNotice } from '@/components/ui/status'
import { ResultPanel } from '@/components/ui/result-panel'

export function VoiceClonePanel({ gatewayUrl, onConfigure }: { gatewayUrl: string; onConfigure: () => void }) {
  const [sourceFile, setSourceFile] = useState<File | null>(null)
  const [fileId, setFileId] = useState('')
  const [voiceId, setVoiceId] = useState('')
  const [name, setName] = useState('')
  const [previewText, setPreviewText] = useState('你好，这是通过安全网关生成的音色试听。')
  const [result, setResult] = useState<unknown>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<1 | 2 | 3 | null>(null)

  // 版本管理
  const [versions, setVersions] = useState<VoiceVersion[]>([])
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null)
  const [lastCreatedVersionId, setLastCreatedVersionId] = useState<string | null>(null)

  const addRun = useConsoleStore((state) => state.addRun)
  const finishRun = useConsoleStore((state) => state.finishRun)

  // 加载已有版本列表
  const refreshVersions = useCallback(async () => {
    try {
      const list = await listVoiceVersions()
      setVersions(list)
      const sel = list.find((v) => v.status === 'selected')
      if (sel) setSelectedVersionId(sel.id)
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    refreshVersions().catch(() => {})
  }, [refreshVersions])

  const execute = async (step: 1 | 2 | 3, label: string, action: () => Promise<unknown>) => {
    const id = uuid(); setBusy(step); setError(''); setResult(undefined)
    addRun({ id, capability: 'voice', label, status: 'running', startedAt: Date.now() })
    try { const value = await action(); setResult(value); finishRun(id, 'succeeded'); return value }
    catch (caught) { setError(getErrorMessage(caught)); finishRun(id, 'failed'); return undefined }
    finally { setBusy(null) }
  }

  const handleUpload = async (event: FormEvent) => {
    event.preventDefault()
    if (!sourceFile) return
    const value: any = await execute(1, 'Voice · 上传样本', () => uploadFile(sourceFile, 'voice_clone'))
    if (value && typeof value === 'object' && 'id' in value) setFileId(String(value.id))
  }

  const handleClone = async (event: FormEvent) => {
    event.preventDefault()
    if (!fileId || !voiceId.trim()) return
    const value: any = await execute(2, 'Voice · 创建克隆', () => createVoiceClone({ fileId, voiceId: voiceId.trim(), name: name.trim() || undefined }))
    // 克隆成功后创建版本记录
    if (value) {
      const verId = uuid()
      await createVoiceVersion({ id: verId, voice_id: voiceId.trim(), file_id: fileId, name: name.trim(), created_at: Date.now() }).catch(() => {})
      setLastCreatedVersionId(verId)
      await refreshVersions()
    }
  }

  const handlePreview = async (event: FormEvent) => {
    event.preventDefault()
    if (!voiceId.trim() || !previewText.trim()) return
    const value: any = await execute(3, 'Voice · 试听', () => synthesizeSpeech({ model: 'speech-2.8-hd', text: previewText.trim(), voiceId: voiceId.trim(), format: 'mp3' }))
    // 试听成功后更新最新版本的 tts_audio_url
    if (value && lastCreatedVersionId) {
      const audioUrl =
        value?.audioUrl ||
        (value?.data?.audioUrl) ||
        (typeof value === 'object' ? value?.url : null)
      if (audioUrl) {
        await updateVoiceVersion(lastCreatedVersionId, { tts_audio_url: audioUrl, tts_text: previewText.trim() }).catch(() => {})
        await refreshVersions()
      }
    }
  }

  const handleSelectVersion = async (versionId: string) => {
    await updateVoiceVersion(versionId, { status: 'selected' })
    setSelectedVersionId(versionId)
    await refreshVersions()
  }

  const handleDiscardVersion = async (versionId: string) => {
    await updateVoiceVersion(versionId, { status: 'discarded' })
    if (selectedVersionId === versionId) setSelectedVersionId(null)
    await refreshVersions()
  }

  const handleDeleteVersion = async (versionId: string) => {
    await deleteVoiceVersion(versionId)
    if (selectedVersionId === versionId) setSelectedVersionId(null)
    await refreshVersions()
  }

  const stepClass = (done: boolean) =>
    `grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${done ? 'bg-emerald-500 text-white' : 'bg-zinc-900 text-white'}`

  const statusBadge = (status: string) => {
    if (status === 'selected') return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700"><CheckCircle2 className="h-3 w-3" />最终版本</span>
    if (status === 'discarded') return <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[10px] text-zinc-400">已废弃</span>
    return <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-[10px] text-orange-600">草稿</span>
  }

  return (
    <CapabilityForm title="Voice Clone" subtitle="依次完成样本上传、创建音色与 TTS 试听；每一步都依赖真实网关响应。" gatewayUrl={gatewayUrl} onConfigure={onConfigure}>
      <div className="space-y-5">

        {/* === 3 步工作流 === */}
        {/* 步骤 1: 上传 */}
        <form onSubmit={handleUpload} className="rounded-2xl border border-zinc-200 p-4">
          <div className="flex gap-3">
            <span className={stepClass(Boolean(fileId))}>{fileId ? <Check className="h-4 w-4" /> : '1'}</span>
            <div className="flex-1 space-y-3">
              <div><h3 className="font-semibold text-zinc-900">上传声音样本</h3><p className="mt-1 text-xs text-zinc-500">网关应校验格式、时长和文件大小，并返回文件 ID。</p></div>
              <FileUpload
                accept="audio/*"
                selectedFile={sourceFile}
                onSelect={setSourceFile}
                onClear={() => setSourceFile(null)}
                uploading={busy === 1}
                label="选择音频文件"
                hint="支持 MP3、WAV、M4A"
              />
              <PrimaryButton type="submit" disabled={!sourceFile || busy !== null}><Upload className="h-4 w-4" />上传样本</PrimaryButton>
            </div>
          </div>
        </form>

        {/* 步骤 2: 克隆 */}
        <form onSubmit={handleClone} className="rounded-2xl border border-zinc-200 p-4">
          <div className="flex gap-3">
            <span className={stepClass(false)}>2</span>
            <div className="flex-1 space-y-3">
              <div><h3 className="font-semibold text-zinc-900">创建克隆音色</h3><p className="mt-1 text-xs text-zinc-500">Voice ID 需符合你的网关和 MiniMax 账户规则。</p></div>
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="样本 File ID"><Input value={fileId} onChange={(e) => setFileId(e.target.value)} placeholder="步骤 1 自动填充，也可手动输入" /></Field>
                <Field label="Voice ID"><Input value={voiceId} onChange={(e) => setVoiceId(e.target.value)} placeholder="自定义唯一音色 ID" /></Field>
              </div>
              <Field label="显示名称" hint="可选"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <PrimaryButton type="submit" disabled={!fileId || !voiceId.trim() || busy !== null}><Mic2 className="h-4 w-4" />创建音色</PrimaryButton>
            </div>
          </div>
        </form>

        {/* 步骤 3: 试听 */}
        <form onSubmit={handlePreview} className="rounded-2xl border border-zinc-200 p-4">
          <div className="flex gap-3">
            <span className={stepClass(false)}>3</span>
            <div className="flex-1 space-y-3">
              <div><h3 className="font-semibold text-zinc-900">生成试听</h3><p className="mt-1 text-xs text-zinc-500">使用已创建的 Voice ID 发起真实 TTS。</p></div>
              <Field label="试听文本"><Textarea value={previewText} onChange={(e) => setPreviewText(e.target.value)} /></Field>
              <PrimaryButton type="submit" disabled={!voiceId.trim() || !previewText.trim() || busy !== null}><Play className="h-4 w-4" />生成试听</PrimaryButton>
            </div>
          </div>
        </form>

        {/* 状态提示 */}
        {busy ? <LoadingNotice message={`正在执行第 ${busy} 步…`} /> : null}
        {error ? <ErrorNotice message={error} /> : null}
        {fileId ? <SuccessNotice message={`已获得样本文件 ID：${fileId}`} /> : null}
        <ResultPanel value={result} title="当前步骤响应" mediaType="audio" />

        {/* === 版本列表 === */}
        {versions.length > 0 && (
          <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
            <header className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-800">
                <Mic2 className="h-4 w-4 text-purple-500" />
                音色版本 ({versions.length})
              </h3>
              <span className="text-[10px] text-zinc-400">选中最终版本后 MiniMax 才计费</span>
            </header>
            <div className="divide-y divide-zinc-100">
              {versions.map((ver) => (
                <div key={ver.id} className={`px-4 py-3 transition ${ver.status === 'selected' ? 'bg-emerald-50/60' : 'hover:bg-zinc-50'}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium text-sm text-zinc-800">{ver.name || ver.voice_id}</span>
                        {statusBadge(ver.status)}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-zinc-500">
                        <span>Voice ID: <code className="text-zinc-700">{ver.voice_id}</code></span>
                        <span>File ID: <code className="text-zinc-700">{ver.file_id.slice(0, 12)}…</code></span>
                        <span>创建于 {new Date(ver.created_at).toLocaleTimeString('zh-CN')}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {ver.tts_audio_url ? (
                        <audio controls src={ver.tts_audio_url} className="h-8 w-32" preload="none" />
                      ) : null}
                      {ver.status !== 'selected' ? (
                        <button
                          type="button"
                          onClick={() => handleSelectVersion(ver.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 px-2.5 py-1 text-[11px] font-medium text-emerald-700 transition hover:bg-emerald-50"
                          title="选中为最终版本（MiniMax 开始计费）"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          选中
                        </button>
                      ) : null}
                      {ver.status !== 'selected' && ver.status !== 'discarded' ? (
                        <button
                          type="button"
                          onClick={() => handleDiscardVersion(ver.id)}
                          className="rounded-lg p-1.5 text-zinc-300 transition hover:text-orange-500"
                          title="废弃此版本"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => handleDeleteVersion(ver.id)}
                        className="rounded-lg p-1.5 text-zinc-300 transition hover:text-red-500"
                        title="删除此版本"
                      >
                        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

      </div>
    </CapabilityForm>
  )
}
