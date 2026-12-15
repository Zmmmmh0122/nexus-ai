import React, { useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Layers,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type {
  DashboardCardConfig,
  Locale,
  ModuleId,
  OverviewSnapshot,
  TimeRange,
} from '@nexus-ai/contracts';
import { MODULE_META, labelStatus } from '../lib/i18n';
import { TelemetryBoard } from './TelemetryBoard';

interface OverviewViewProps {
  snapshot: OverviewSnapshot | null;
  loading: boolean;
  locale: Locale;
  cards: DashboardCardConfig[];
  onChangeTimeRange: (range: TimeRange) => void;
  onToggleCard: (cardId: string) => void;
  onRefresh: () => void;
  onSyncLocalAccounts: () => Promise<void>;
  onNavigate: (id: ModuleId) => void;
}

const CARD_LABELS: Record<string, { zh: string; en: string }> = {
  kpi_summary: { zh: '遥测总览与三大公司分栏', en: 'Telemetry & 3-Company Split' },
  recent_activity: { zh: '实时本地事件流与智能体状态', en: 'Live Event Bus & Agent Status' },
  module_matrix: { zh: '八大核心模块导航', en: '8-Module Navigation' },
};

export const OverviewView: React.FC<OverviewViewProps> = ({
  snapshot,
  loading,
  locale,
  cards,
  onChangeTimeRange,
  onToggleCard,
  onRefresh,
  onSyncLocalAccounts,
  onNavigate,
}) => {
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const isVisible = (id: string) => cards.find((c) => c.id === id)?.visible ?? true;

  if (!snapshot) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-[var(--nx-text-secondary)]">
          <RefreshCw className="h-4 w-4 animate-spin text-violet-400" />
          {locale === 'zh-CN' ? '正在从本地服务获取实时快照...' : 'Loading live snapshot from local service...'}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1380px] space-y-5 pb-10">
      {/* Compact Command Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight text-[var(--nx-text)]">
            {locale === 'zh-CN' ? '智枢遥测总览' : 'Nexus Telemetry Overview'}
          </h1>
          <span className="nx-mono hidden rounded-full border border-violet-500/25 bg-violet-500/10 px-2.5 py-0.5 text-[10px] text-violet-300 sm:inline-block">
            Local-First · #{snapshot.event_cursor}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => setCustomizeOpen((v) => !v)}
              className="nx-card inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {locale === 'zh-CN' ? '自定义视图' : 'Customize'}
            </button>

            {customizeOpen && (
              <div className="nx-card absolute right-0 z-30 mt-2 w-60 rounded-2xl p-3 shadow-2xl">
                <div className="mb-2 text-xs font-semibold text-[var(--nx-text)]">
                  {locale === 'zh-CN' ? '显示面板（持久化保存）' : 'Visible Panels'}
                </div>
                <div className="space-y-1.5">
                  {Object.entries(CARD_LABELS).map(([id, lbl]) => (
                    <label
                      key={id}
                      className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-xs hover:bg-[var(--nx-surface-elevated)]"
                    >
                      <span className="text-[var(--nx-text-secondary)]">{locale === 'zh-CN' ? lbl.zh : lbl.en}</span>
                      <input
                        type="checkbox"
                        checked={isVisible(id)}
                        onChange={() => onToggleCard(id)}
                        className="h-3.5 w-3.5 accent-violet-500"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            className="nx-card inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-violet-400' : ''}`} />
            {locale === 'zh-CN' ? '刷新' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Quota / Warning Banner */}
      {snapshot.alerts.filter((a) => a.severity === 'warning' || a.severity === 'error').length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/8 px-4 py-3">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[var(--nx-text)]">
              {snapshot.alerts.find((a) => a.severity !== 'info')?.title}
            </div>
            <p className="mt-0.5 text-xs text-[var(--nx-text-secondary)]">
              {snapshot.alerts.find((a) => a.severity !== 'info')?.description}
            </p>
          </div>
        </div>
      )}

      {/* Main Image-2 Telemetry Dashboard + 3-Company Split */}
      {isVisible('kpi_summary') && (
        <TelemetryBoard
          locale={locale}
          timeRange={snapshot.time_range}
          onChangeTimeRange={onChangeTimeRange}
          onSyncLocalAccounts={onSyncLocalAccounts}
          syncing={loading}
        />
      )}

      {/* Agent Runtime & Live Local Event Bus Row */}
      {isVisible('recent_activity') && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="nx-card flex flex-col justify-between rounded-2xl p-5 lg:col-span-5">
            <div>
              <div className="text-sm font-semibold text-[var(--nx-text)]">
                {locale === 'zh-CN' ? '本地智能体与任务状态' : 'Local Agents & Tasks'}
              </div>
              <p className="mt-0.5 text-xs text-[var(--nx-text-muted)]">
                Claude Code · OpenAI Codex · Gemini CLI 协同调度状态
              </p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="nx-surface-elevated rounded-xl p-3.5">
                  <div className="flex items-center justify-between text-xs text-[var(--nx-text-secondary)]">
                    <span>运行中智能体</span>
                    <Bot className="h-4 w-4 text-emerald-400" />
                  </div>
                  <div className="nx-mono mt-2 text-2xl font-bold text-[var(--nx-text)]">
                    {snapshot.metrics.active_agents.value ?? 0}
                  </div>
                </div>
                <div className="nx-surface-elevated rounded-xl p-3.5">
                  <div className="flex items-center justify-between text-xs text-[var(--nx-text-secondary)]">
                    <span>24h 完成任务</span>
                    <CheckCircle2 className="h-4 w-4 text-violet-400" />
                  </div>
                  <div className="nx-mono mt-2 text-2xl font-bold text-[var(--nx-text)]">
                    {snapshot.metrics.completed_tasks_today.value ?? 0}
                  </div>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('agents')}
              className="mt-4 w-full rounded-xl bg-violet-500/15 py-2 text-xs font-semibold text-violet-300 transition-colors hover:bg-violet-500/25"
            >
              进入智能体编排中心 →
            </button>
          </div>

          <div className="nx-card flex flex-col rounded-2xl p-5 lg:col-span-7">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-[var(--nx-text)]">
                  {locale === 'zh-CN' ? '实时事件总线' : 'Live Local Event Bus'}
                </h2>
              </div>
              <span className="nx-mono rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                #{snapshot.event_cursor}
              </span>
            </div>
            <div className="grid max-h-44 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {snapshot.recent_events.slice(0, 8).map((ev) => (
                <div
                  key={ev.event_id}
                  className="nx-surface-elevated flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="nx-mono text-[10px] text-violet-400">#{ev.sequence}</span>
                      <span className="nx-mono truncate text-xs font-medium text-[var(--nx-text)]">{ev.type}</span>
                    </div>
                    <div className="truncate text-[10px] text-[var(--nx-text-muted)]">
                      {ev.subject.type}:{ev.subject.id}
                    </div>
                  </div>
                  <span className="nx-mono shrink-0 text-[10px] text-[var(--nx-text-muted)]">
                    {new Date(ev.occurred_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 8-Module Quick Matrix */}
      {isVisible('module_matrix') && (
        <div className="nx-card rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-violet-400" />
              <h2 className="text-sm font-semibold text-[var(--nx-text)]">
                {locale === 'zh-CN' ? '八大核心模块矩阵' : '8-Module Matrix'}
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {snapshot.modules.map((mod) => {
              const meta = MODULE_META[mod.id];
              const isImpl = mod.status === 'implemented';
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onNavigate(mod.id)}
                  className="nx-surface-elevated group flex flex-col justify-between rounded-xl p-3.5 text-left transition-all hover:border-violet-500/40"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--nx-text)]">
                        {locale === 'zh-CN' ? meta.zh : meta.en}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          isImpl
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-white/5 text-[var(--nx-text-muted)]'
                        }`}
                      >
                        {labelStatus(mod.status, locale)}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-[var(--nx-text-secondary)]">
                      {mod.note}
                    </p>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-[10px] text-[var(--nx-text-muted)]">
                    <span className="nx-mono">{mod.target_version}</span>
                    <Sparkles className="h-3 w-3 text-violet-400 opacity-0 transition-opacity group-hover:opacity-100" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
