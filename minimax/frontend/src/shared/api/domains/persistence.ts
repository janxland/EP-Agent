import { fetchJson } from '@/shared/api/client'
import type { ChatMessage, RunState } from '@/state/console-store'

// ── 聊天消息 ──────────────────────────────────────────────────────

export type MessageRow = {
  id: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
}

export async function loadMessages(): Promise<MessageRow[]> {
  return fetchJson<MessageRow[]>('/api/chat/messages')
}

export async function saveMessage(msg: ChatMessage): Promise<void> {
  await fetchJson('/api/chat/messages', {
    method: 'POST',
    body: { ...msg, created_at: '' },
  })
}

export async function clearMessages(): Promise<void> {
  await fetchJson('/api/chat/messages', { method: 'DELETE' })
}

// ── 运行记录 ──────────────────────────────────────────────────────

export type RunRow = {
  id: string
  capability: string
  label: string
  status: string
  started_at: number
  completed_at: number | null
  result?: string
}

export async function loadRuns(): Promise<RunRow[]> {
  return fetchJson<RunRow[]>('/api/runs')
}

export async function saveRun(run: RunState): Promise<void> {
  const body: Record<string, unknown> = {
    id: run.id,
    capability: run.capability,
    label: run.label,
    status: run.status,
    started_at: run.startedAt,
  }
  if (run.result) body.result = JSON.stringify(run.result)
  if (run.completedAt) body.completed_at = run.completedAt
  await fetchJson('/api/runs', {
    method: 'POST',
    body,
  })
}

export async function updateRun(
  id: string,
  data: { status?: RunState['status']; completedAt?: number; result?: string },
): Promise<void> {
  const body: Record<string, unknown> = {}
  if (data.status !== undefined) body.status = data.status
  if (data.completedAt !== undefined) body.completed_at = data.completedAt
  if (data.result !== undefined) body.result = data.result
  await fetchJson(`/api/runs/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body,
  })
}

export async function clearRuns(): Promise<void> {
  await fetchJson('/api/runs', { method: 'DELETE' })
}
