import { fetchJson } from '@/shared/api/client'

export type ModelInfo = {
  id: string
  description: string
}

export type ModelMap = Record<string, ModelInfo[]>

export async function loadModels(capability?: string): Promise<ModelMap | ModelInfo[]> {
  const path = capability ? `/api/models?capability=${encodeURIComponent(capability)}` : '/api/models'
  return fetchJson<ModelMap>(path)
}
