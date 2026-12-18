import { fetchJson } from '@/shared/api/client'

export type VoiceVersion = {
  id: string
  voice_id: string
  file_id: string
  name: string
  tts_audio_url: string
  tts_text: string
  status: 'draft' | 'selected' | 'discarded'
  created_at: number
  updated_at: number
}

export type VoiceVersionCreate = {
  id: string
  voice_id: string
  file_id: string
  name?: string
  created_at?: number
}

export function listVoiceVersions(): Promise<VoiceVersion[]> {
  return fetchJson<VoiceVersion[]>('/api/voice/versions')
}

export function getSelectedVoiceVersion(): Promise<VoiceVersion | null> {
  return fetchJson<VoiceVersion | null>('/api/voice/versions/selected')
}

export function createVoiceVersion(body: VoiceVersionCreate): Promise<{ ok: boolean }> {
  return fetchJson('/api/voice/versions', { method: 'POST', body })
}

export function updateVoiceVersion(
  versionId: string,
  body: { name?: string; tts_audio_url?: string; tts_text?: string; status?: string },
): Promise<{ ok: boolean }> {
  return fetchJson(`/api/voice/versions/${encodeURIComponent(versionId)}`, { method: 'PUT', body })
}

export function deleteVoiceVersion(versionId: string): Promise<{ ok: boolean }> {
  return fetchJson(`/api/voice/versions/${encodeURIComponent(versionId)}`, { method: 'DELETE' })
}
