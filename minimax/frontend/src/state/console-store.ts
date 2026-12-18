'use client'

import { create } from 'zustand'
import { loadMessages, saveMessage, clearMessages, loadRuns, saveRun, updateRun, clearRuns } from '@/shared/api/domains/persistence'
import type { MessageRow, RunRow } from '@/shared/api/domains/persistence'

export type CapabilityId = 'text' | 'image' | 'video' | 'speech' | 'voice' | 'music' | 'files' | 'jobs'

export type WorkbenchTab = {
  id: string
  capability: CapabilityId
  title: string
}

export type RunState = {
  id: string
  capability: CapabilityId
  label: string
  status: 'running' | 'succeeded' | 'failed' | 'cancelled'
  startedAt: number
  completedAt?: number
  /** 流式进度（仅用于流式调用，如音乐流式生成） */
  progress?: {
    receivedBytes: number
    totalBytes?: number
    chunks: number
    startedAt: number
  }
  /** 完成任务后的结果摘要（用于详情面板展示） */
  result?: {
    audioUrl?: string
    imageUrl?: string
    videoUrl?: string
    lyrics?: string
    durationMs?: number
    summary?: string
    /** MiniMax 异步任务 ID（视频/长文本 TTS），用于查询最新状态 */
    taskId?: string
    /** 以下为音乐生成专属元数据 */
    model?: string
    prompt?: string
    referenceFileId?: string
    trace_id?: string
    totalSize?: number
  }
  /** 错误信息（用于详情面板展示） */
  error?: string
}

export type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
}

type ConsoleState = {
  capability: CapabilityId
  tabs: WorkbenchTab[]
  activeTabId: string
  runs: RunState[]
  chatMessages: ChatMessage[]
  streamText: string
  resourceOpen: boolean
  inspectorOpen: boolean
  selectedRunId: string | null
  ready: boolean
  setCapability: (capability: CapabilityId) => void
  closeTab: (id: string) => void
  setActiveTab: (id: string) => void
  addRun: (run: RunState) => void
  finishRun: (id: string, status: RunState['status']) => void
  setSelectedRun: (id: string | null) => void
  updateRunProgress: (id: string, progress: NonNullable<RunState['progress']>) => void
  setRunResult: (id: string, result: NonNullable<RunState['result']>) => void
  setRunError: (id: string, error: string) => void
  addChatMessage: (message: ChatMessage) => void
  setStreamText: (text: string) => void
  appendStreamText: (text: string) => void
  clearChat: () => void
  toggleResource: () => void
  toggleInspector: () => void
  /** 从后端 SQLite 加载持久化数据（页面启动时调用一次） */
  hydrate: () => Promise<void>
}

const titles: Record<CapabilityId, string> = {
  text: 'Text Playground',
  image: 'Image Generation',
  video: 'Video Generation',
  speech: 'Speech Synthesis',
  voice: 'Voice Clone',
  music: 'Music Generation',
  files: 'Files',
  jobs: 'Jobs',
}

const initialTab: WorkbenchTab = { id: 'text', capability: 'text', title: titles.text }

function toRunState(row: RunRow): RunState {
  let result: RunState['result'] = undefined
  if (row.result) {
    try { result = JSON.parse(row.result) } catch { /* ignore */ }
  }
  return {
    id: row.id,
    capability: row.capability as CapabilityId,
    label: row.label,
    status: row.status as RunState['status'],
    startedAt: row.started_at,
    completedAt: row.completed_at ?? undefined,
    result,
  }
}

function toChatMessage(row: MessageRow): ChatMessage {
  return { id: row.id, role: row.role, content: row.content }
}

export const useConsoleStore = create<ConsoleState>((set, get) => ({
  capability: 'text',
  tabs: [initialTab],
  activeTabId: initialTab.id,
  runs: [],
  chatMessages: [],
  streamText: '',
  resourceOpen: false,
  inspectorOpen: false,
  selectedRunId: null,
  ready: false,

  hydrate: async () => {
    try {
      const [msgRows, runRows] = await Promise.all([loadMessages(), loadRuns()])
      set({
        chatMessages: msgRows.map(toChatMessage),
        runs: runRows.map(toRunState),
        ready: true,
      })
    } catch {
      // 后端未启动或首次使用：保持空状态
      set({ ready: true })
    }
  },

  setCapability: (capability) =>
    set((state) => {
      const existing = state.tabs.find((tab) => tab.capability === capability)
      const tab = existing ?? { id: capability, capability, title: titles[capability] }
      return {
        capability,
        tabs: existing ? state.tabs : [...state.tabs, tab],
        activeTabId: tab.id,
        resourceOpen: false,
      }
    }),
  closeTab: (id) =>
    set((state) => {
      if (state.tabs.length === 1) return state
      const index = state.tabs.findIndex((tab) => tab.id === id)
      const tabs = state.tabs.filter((tab) => tab.id !== id)
      const fallback = tabs[Math.max(0, index - 1)] ?? tabs[0]
      const active = state.activeTabId === id ? fallback : tabs.find((tab) => tab.id === state.activeTabId) ?? fallback
      return { tabs, activeTabId: active.id, capability: active.capability }
    }),
  setActiveTab: (id) =>
    set((state) => {
      const tab = state.tabs.find((item) => item.id === id)
      return tab ? { activeTabId: id, capability: tab.capability } : state
    }),
  addRun: (run) => {
    saveRun(run).catch((err) => console.error('[persist] saveRun 失败:', err))
    set((state) => ({ runs: [run, ...state.runs].slice(0, 20) }))
  },
  finishRun: (id, status) => {
    // 从当前 store 中读取已完成任务的 result 和 error
    const run = get().runs.find((r) => r.id === id)
    let resultJson = run?.result ? JSON.stringify(run.result) : undefined
    // 失败时确保 error 被持久化到 result 字段
    if (status === 'failed' && run?.error) {
      const merged = run?.result ? { ...run.result, error: run.error } : { error: run.error }
      resultJson = JSON.stringify(merged)
    }
    updateRun(id, { status, completedAt: Date.now(), result: resultJson }).catch((err) => console.error('[persist] updateRun 失败:', err))
    set((state) => ({
      runs: state.runs.map((run) =>
        run.id === id ? { ...run, status, completedAt: Date.now() } : run
      ),
    }))
  },
  setSelectedRun: (id) => set({ selectedRunId: id }),
  updateRunProgress: (id, progress) => {
    set((state) => ({
      runs: state.runs.map((run) =>
        run.id === id ? { ...run, progress } : run
      ),
    }))
  },
  setRunResult: (id, result) => {
    set((state) => ({
      runs: state.runs.map((run) =>
        run.id === id ? { ...run, result } : run
      ),
    }))
  },
  setRunError: (id, error) => {
    set((state) => ({
      runs: state.runs.map((run) =>
        run.id === id ? { ...run, error } : run
      ),
    }))
  },
  addChatMessage: (message) => {
    saveMessage(message).catch(() => {})  // 持久化
    set((state) => ({ chatMessages: [...state.chatMessages, message] }))
  },
  setStreamText: (streamText) => set({ streamText }),
  appendStreamText: (text) => set((state) => ({ streamText: state.streamText + text })),
  clearChat: () => {
    clearMessages().catch(() => {})  // 持久化
    set({ chatMessages: [], streamText: '' })
  },
  toggleResource: () => set((state) => ({ resourceOpen: !state.resourceOpen })),
  toggleInspector: () => set((state) => ({ inspectorOpen: !state.inspectorOpen })),
}))
