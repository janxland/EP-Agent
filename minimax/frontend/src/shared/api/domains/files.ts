import { fetchForm, fetchJson } from '@/shared/api/client'
import type { FileRecord } from '@/shared/types/api'

export type FileListResponse = { items: FileRecord[]; nextCursor?: string }

export function listFiles(cursor?: string): Promise<FileListResponse> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
  return fetchJson<FileListResponse>(`/v1/files${query}`)
}

export function uploadFile(file: File, purpose: string): Promise<FileRecord> {
  const form = new FormData()
  form.append('file', file)
  form.append('purpose', purpose)
  return fetchForm<FileRecord>('/v1/files/upload', form, { method: 'POST' })
}

export function removeFile(fileId: string): Promise<void> {
  return fetchJson<void>(`/v1/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' })
}

/** 查询文件详情（含 download_url） */
export function getFileDetail(fileId: string): Promise<Record<string, unknown>> {
  return fetchJson<Record<string, unknown>>(`/v1/files/${encodeURIComponent(fileId)}`)
}

// ── 资源管理 ──────────────────────────────────────────────────────

export type ResourceRow = {
  id: string
  source: string
  category: string
  filename: string
  file_id: string | null
  local_path: string | null
  remote_url: string | null
  mime_type: string | null
  size: number | null
  run_id: string | null
  metadata: string | null
  created_at: number
  updated_at: number
}

export type ResourceListResponse = {
  items: ResourceRow[]
  total: number
}

export function listResources(params?: {
  source?: string
  category?: string
  limit?: number
  offset?: number
}): Promise<ResourceListResponse> {
  const sp = new URLSearchParams()
  if (params?.source) sp.set('source', params.source)
  if (params?.category) sp.set('category', params.category)
  if (params?.limit) sp.set('limit', String(params.limit))
  if (params?.offset) sp.set('offset', String(params.offset))
  const qs = sp.toString()
  return fetchJson<ResourceListResponse>(`/api/resources${qs ? `?${qs}` : ''}`)
}

export function deleteResource(id: string): Promise<void> {
  return fetchJson<void>(`/api/resources/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
