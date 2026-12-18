'use client'

import { useEffect, useRef, useState } from 'react'
import { CapabilityRail } from '@/components/console/capability-rail'
import { ResourcePanel } from '@/components/console/resource-panel'
import { InspectorPanel } from '@/components/console/inspector-panel'
import { RunDetailModal } from '@/components/console/run-detail-modal'
import { ConsoleHeader } from '@/components/console/console-header'
import { WorkbenchTabs } from '@/components/console/workbench-tabs'
import { GatewaySettings } from '@/components/console/gateway-settings'
import { TextPlayground } from '@/features/text/text-playground'
import { SpeechPanel } from '@/features/speech/speech-panel'
import { VoiceClonePanel } from '@/features/voice/voice-clone-panel'
import { ImagePanel, MusicPanel, VideoPanel } from '@/features/media/media-panels'
import { FilesPanel } from '@/features/files/files-panel'
import { JobsPanel } from '@/features/jobs/jobs-panel'
import { getGatewayUrl } from '@/shared/api/client'
import { useConsoleStore, type CapabilityId } from '@/state/console-store'

const CAPABILITIES: CapabilityId[] = ['text', 'speech', 'voice', 'image', 'video', 'music', 'files', 'jobs']

/** 从路径名提取能力 ID，例如 "/voice" → "voice"，"/" → "text" */
function pathToCapability(path: string): CapabilityId {
  const slug = path.replace(/^\/+/, '').replace(/\/+$/, '') as CapabilityId
  return CAPABILITIES.includes(slug) ? slug : 'text'
}

export default function ConsolePage() {
  const capability = useConsoleStore((state) => state.capability)
  const setCapability = useConsoleStore((state) => state.setCapability)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [gatewayUrl, setGatewayUrl] = useState('')
  const readyRef = useRef(false)

  // ---- 首次加载：从路径恢复面板，并清理残留的 ?tab= 参数 ----
  useEffect(() => {
    const url = new URL(window.location.href)
    const fromPath = pathToCapability(url.pathname)
    setCapability(fromPath)

    // 如果 URL 有残留的 ?tab= 或不同于 /voice 的路径，清理掉
    if (url.searchParams.has('tab') || url.pathname !== '/' + fromPath) {
      window.history.replaceState(null, '', '/' + fromPath)
    }

    setGatewayUrl(getGatewayUrl())
    readyRef.current = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- panel 切换 → pushState 更新路径 ----
  useEffect(() => {
    if (!readyRef.current) return
    const url = new URL(window.location.href)
    const expected = '/' + capability
    if (url.pathname !== expected) {
      window.history.pushState(null, '', expected)
    }
  }, [capability])

  // ---- 浏览器前进/后退 → popstate 监听 ----
  useEffect(() => {
    const onPop = () => {
      const fromPath = pathToCapability(window.location.pathname)
      if (fromPath !== capability) {
        setCapability(fromPath)
      }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [capability, setCapability])

  const shared = { gatewayUrl, onConfigure: () => setSettingsOpen(true) }

  return (
    <main className="console-shell">
      <CapabilityRail />
      <ResourcePanel />
      <section className="workbench min-w-0 bg-white">
        <ConsoleHeader gatewayUrl={gatewayUrl} onOpenSettings={() => setSettingsOpen(true)} />
        <WorkbenchTabs />
        <div className="min-h-0 flex-1 overflow-hidden">
          <div className={capability === 'text' ? 'h-full' : 'hidden'}><TextPlayground {...shared} /></div>
          <div className={capability === 'speech' ? 'h-full' : 'hidden'}><SpeechPanel {...shared} /></div>
          <div className={capability === 'voice' ? 'h-full' : 'hidden'}><VoiceClonePanel {...shared} /></div>
          <div className={capability === 'image' ? 'h-full' : 'hidden'}><ImagePanel {...shared} /></div>
          <div className={capability === 'video' ? 'h-full' : 'hidden'}><VideoPanel {...shared} /></div>
          <div className={capability === 'music' ? 'h-full' : 'hidden'}><MusicPanel {...shared} /></div>
          <div className={capability === 'files' ? 'h-full' : 'hidden'}><FilesPanel {...shared} /></div>
          <div className={capability === 'jobs' ? 'h-full' : 'hidden'}><JobsPanel {...shared} /></div>
        </div>
      </section>
      <InspectorPanel gatewayUrl={gatewayUrl} />
      <GatewaySettings open={settingsOpen} onClose={() => setSettingsOpen(false)} onSaved={setGatewayUrl} />
      <RunDetailModal />
    </main>
  )
}
