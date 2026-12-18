'use client'

import { useRef, useState } from 'react'
import { FileUp, Music2, UploadCloud, X } from 'lucide-react'

export type FileUploadProps = {
  /** 接受的文件类型，如 "audio/*", ".mp3,.wav" */
  accept?: string
  /** 当前选中的文件 */
  selectedFile: File | null
  /** 选择文件回调 */
  onSelect: (file: File) => void
  /** 清除文件回调 */
  onClear: () => void
  /** 是否正在上传 */
  uploading?: boolean
  /** 上传完成后的预览 URL（如已上传音频的 Blob URL 或远程 URL） */
  previewUrl?: string | null
  /** 是否显示媒体预览（默认 true） */
  showPreview?: boolean
  /** 标签文字 */
  label?: string
  /** 提示文字 */
  hint?: string
}

export function FileUpload({
  accept,
  selectedFile,
  onSelect,
  onClear,
  uploading = false,
  previewUrl,
  showPreview = true,
  label,
  hint,
}: FileUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)

  const handleFile = (file: File) => {
    if (file) onSelect(file)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file) handleFile(file)
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) handleFile(file)
    // 重置 input 值，允许重复选择同一文件
    e.target.value = ''
  }

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const isAudio = selectedFile?.type.startsWith('audio/') || accept?.includes('audio')

  // 生成本地预览 URL（仅用于未上传的文件预览）
  const localPreviewUrl = selectedFile && isAudio && !previewUrl
    ? URL.createObjectURL(selectedFile)
    : null

  return (
    <div className="space-y-2">
      {/* 标签 */}
      {label && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-zinc-700">{label}</span>
          {hint && <span className="text-xs text-zinc-400">{hint}</span>}
        </div>
      )}

      {/* 拖拽上传区 */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        className={`
          relative flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl
          border-2 border-dashed px-6 py-8 text-center transition
          ${dragOver
            ? 'border-orange-400 bg-orange-50'
            : selectedFile
              ? 'border-emerald-300 bg-emerald-50/30'
              : 'border-zinc-200 bg-zinc-50 hover:border-zinc-300 hover:bg-zinc-100/50'
          }
          ${uploading ? 'pointer-events-none opacity-60' : ''}
        `}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          onChange={handleChange}
          className="hidden"
        />

        {uploading ? (
          <>
            <div className="flex items-center gap-2">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-orange-400 border-t-transparent" />
              <span className="text-sm font-medium text-orange-600">上传中…</span>
            </div>
            <span className="text-xs text-zinc-400">正在将文件上传至网关</span>
          </>
        ) : selectedFile ? (
          <>
            <div className="flex items-center gap-2.5">
              {isAudio ? (
                <div className="grid h-10 w-10 place-items-center rounded-xl bg-orange-100">
                  <Music2 className="h-5 w-5 text-orange-600" />
                </div>
              ) : (
                <div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-100">
                  <FileUp className="h-5 w-5 text-blue-600" />
                </div>
              )}
              <div className="text-left">
                <p className="max-w-56 truncate text-sm font-medium text-zinc-800">{selectedFile.name}</p>
                <p className="text-xs text-zinc-400">{formatSize(selectedFile.size)}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onClear() }}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
            >
              <X className="h-3 w-3" />
              移除
            </button>
          </>
        ) : (
          <>
            <div className="grid h-12 w-12 place-items-center rounded-2xl bg-orange-100">
              <UploadCloud className="h-6 w-6 text-orange-500" />
            </div>
            <div>
              <p className="text-sm font-medium text-zinc-700">
                拖拽文件到此处，或<span className="text-orange-600">点击选择</span>
              </p>
              <p className="mt-0.5 text-xs text-zinc-400">
                {accept ? `支持 ${accept} 格式` : '支持所有常见格式'}
              </p>
            </div>
          </>
        )}
      </div>

      {/* 音频预览播放器 */}
      {showPreview && isAudio && (previewUrl || localPreviewUrl) && !uploading && (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <div className="flex items-center gap-2 border-b border-zinc-100 px-3 py-2">
            <Music2 className="h-3.5 w-3.5 text-zinc-400" />
            <span className="text-xs font-medium text-zinc-600">音频预览</span>
            {previewUrl && (
              <span className="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                已上传
              </span>
            )}
          </div>
          <audio controls src={previewUrl || localPreviewUrl!} className="w-full px-3 pb-3 pt-1.5 [&::-webkit-media-controls-panel]:bg-white" preload="auto" />
        </div>
      )}
    </div>
  )
}
