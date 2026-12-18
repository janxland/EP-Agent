'use client'

import { ChevronRight, Circle, ShieldCheck, X } from 'lucide-react'
import { capabilityById } from '@/shared/constants/capabilities'
import { useConsoleStore } from '@/state/console-store'

const statusBadge = {
  running:    'bg-orange-100 text-orange-700',
  succeeded:  'bg-emerald-100 text-emerald-700',
  failed:     'bg-red-100 text-red-700',
  cancelled:  'bg-zinc-100 text-zinc-500',
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`
}

function formatDuration(ts: number, endTs?: number): string {
  if (!endTs) return '-'
  const sec = Math.round((endTs - ts) / 1000)
  if (sec < 60) return `${sec}s`
  return `${Math.floor(sec / 60)}m ${sec % 60}s`
}

export function InspectorPanel({ gatewayUrl }: { gatewayUrl: string }) {
  const capability = useConsoleStore((state) => state.capability)
  const runs = useConsoleStore((state) => state.runs)
  const inspectorOpen = useConsoleStore((state) => state.inspectorOpen)
  const toggleInspector = useConsoleStore((state) => state.toggleInspector)
  const setSelectedRun = useConsoleStore((state) => state.setSelectedRun)

  // 只显示当前活跃领域的运行记录
  const cap = capabilityById[capability]
  const currentRuns = runs.filter((r) => r.capability === capability)

  return (
    <aside className={`inspector-panel border-l border-zinc-200 bg-white ${inspectorOpen ? 'mobile-panel-open' : ''}`}>
      <header className="flex h-14 items-center justify-between border-b border-zinc-100 px-4">
        <div><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-zinc-400">Inspector</p><h2 className="text-sm font-semibold text-zinc-900">运行检查器</h2></div>
        <button type="button" onClick={toggleInspector} className="mobile-only rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100" aria-label="关闭检查器"><X className="h-4 w-4" /></button>
      </header>
      <div className="space-y-5 overflow-y-auto p-4">
        <section className="rounded-2xl border border-zinc-200 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Active capability</p>
          <p className="mt-2 font-semibold text-zinc-900">{cap.label}</p>
          <p className="mt-1 text-xs leading-5 text-zinc-500">{cap.description}</p>
        </section>
        <section>
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-800"><ShieldCheck className="h-4 w-4 text-emerald-600" />安全边界</div>
          <div className={`rounded-xl border px-3 py-2.5 text-xs leading-5 ${gatewayUrl ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-orange-200 bg-orange-50 text-orange-800'}`}>{gatewayUrl ? `已配置网关：${gatewayUrl}` : '未配置网关；不会发起任何官方 API 请求。'}</div>
        </section>

        {/* ── 当前领域任务列表（SQLite 内部数据） ── */}
        <section>
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-800">
            <cap.icon className="h-4 w-4 text-zinc-500" />
            <span>{cap.label}</span>
            <span className="ml-auto text-[10px] font-mono text-zinc-400">{currentRuns.length} 条</span>
          </div>

          {currentRuns.length === 0 ? (
            <p className="rounded-xl border border-dashed border-zinc-200 p-4 text-center text-xs text-zinc-400">{cap.label} 暂无运行记录</p>
          ) : (
            <div className="space-y-1">
              {currentRuns.map((run) => (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => setSelectedRun(run.id)}
                  className="group flex w-full items-center gap-2 rounded-lg border border-zinc-200 px-2.5 py-2 text-left text-[11px] transition hover:border-orange-300 hover:bg-orange-50/40 cursor-pointer"
                >
                  <Circle className={`h-2 w-2 shrink-0 fill-current ${
                    run.status === 'running' ? 'animate-pulse text-orange-500'
                    : run.status === 'succeeded' ? 'text-emerald-500'
                    : run.status === 'failed' ? 'text-red-500'
                    : 'text-zinc-400'
                  }`} />
                  <span className="min-w-0 flex-1 truncate font-medium text-zinc-700">
                    {run.label}
                  </span>
                  <span className={`hidden shrink-0 rounded px-1.5 py-0.5 font-medium 2xl:inline ${
                    run.completedAt ? 'text-zinc-400' : 'text-zinc-300'
                  }`}>
                    {formatDuration(run.startedAt, run.completedAt)}
                  </span>
                  <span className={`rounded px-1.5 py-0.5 font-medium ${statusBadge[run.status]}`}>
                    {run.status === 'running' ? '运行中'
                    : run.status === 'succeeded' ? '已完成'
                    : run.status === 'failed' ? '失败'
                    : '已取消'}
                  </span>
                  <span className="hidden font-mono text-zinc-400 2xl:inline">{formatTime(run.startedAt)}</span>
                  <ChevronRight className="h-3 w-3 shrink-0 text-zinc-300 transition group-hover:text-orange-500" />
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </aside>
  )
}
