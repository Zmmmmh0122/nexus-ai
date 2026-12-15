import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Coins,
  CreditCard,
  Database,
  Layers,
  Radio,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  DashboardCardConfig,
  Locale,
  MetricValue,
  ModuleId,
  OverviewSnapshot,
  TimeRange,
} from '@nexus-ai/contracts';
import { MODULE_META, labelMeasurement, labelStatus } from '../lib/i18n';

interface OverviewViewProps {
  snapshot: OverviewSnapshot | null;
  loading: boolean;
  locale: Locale;
  cards: DashboardCardConfig[];
  onChangeTimeRange: (range: TimeRange) => void;
  onToggleCard: (cardId: string) => void;
  onRefresh: () => void;
  onSyncLocalAccounts: () => void;
  onNavigate: (id: ModuleId) => void;
}

const TARGET_PLATFORMS = [
  { id: 'openai', name: 'ChatGPT / Codex', accent: 'from-emerald-500/20 to-teal-500/5 text-emerald-400', phase: 'V0.2 / V0.3' },
  { id: 'anthropic', name: 'Claude / Claude Code', accent: 'from-amber-500/20 to-orange-500/5 text-amber-400', phase: 'V0.2 / V0.3' },
  { id: 'google', name: 'Gemini API / CLI', accent: 'from-sky-500/20 to-indigo-500/5 text-sky-400', phase: 'V0.2 / V0.3' },
  { id: 'deepseek', name: 'DeepSeek', accent: 'from-blue-500/20 to-cyan-500/5 text-blue-400', phase: 'V0.2' },
  { id: 'openrouter', name: 'OpenRouter', accent: 'from-violet-500/20 to-purple-500/5 text-violet-400', phase: 'V0.2' },
  { id: 'cursor', name: 'Cursor', accent: 'from-slate-500/20 to-zinc-500/5 text-slate-300', phase: 'V0.2' },
];

const CARD_LABELS: Record<string, { zh: string; en: string }> = {
  kpi_summary: { zh: '核心指标总览', en: 'KPI Summary' },
  platform_status: { zh: '平台连接状态', en: 'Platform Connections' },
  usage_trend: { zh: '用量趋势面板', en: 'Usage Trend Panel' },
  recent_activity: { zh: '实时本地事件流', en: 'Live Event Stream' },
  module_matrix: { zh: '八大模块交付矩阵', en: 'Module Delivery Matrix' },
};

function MeasurementBadge({ metric, locale }: { metric: MetricValue; locale: Locale }) {
  const isReported = metric.measurement === 'reported';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
        isReported
          ? 'bg-emerald-500/12 text-emerald-500 dark:text-emerald-400'
          : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${isReported ? 'bg-emerald-400' : 'bg-amber-400'}`} />
      {labelMeasurement(metric.measurement, locale)}
    </span>
  );
}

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
          <RefreshCw className="h-4 w-4 animate-spin text-indigo-400" />
          {locale === 'zh-CN' ? '正在从本地服务获取实时快照...' : 'Loading live snapshot from local service...'}
        </div>
      </div>
    );
  }

  const kpis: Array<{
    key: string;
    title: string;
    metric: MetricValue;
    icon: React.ComponentType<{ className?: string }>;
    accent: string;
  }> = [
    {
      key: 'tokens',
      title: locale === 'zh-CN' ? '今日 Token 消耗' : 'Tokens Today',
      metric: snapshot.metrics.today_tokens,
      icon: Activity,
      accent: 'text-indigo-400 bg-indigo-500/12',
    },
    {
      key: 'api_cost',
      title: locale === 'zh-CN' ? '今日 API 实际费用' : 'API Cost Today',
      metric: snapshot.metrics.today_api_cost,
      icon: Coins,
      accent: 'text-cyan-400 bg-cyan-500/12',
    },
    {
      key: 'sub_cost',
      title: locale === 'zh-CN' ? '本月订阅实付' : 'Subscriptions (Mo)',
      metric: snapshot.metrics.monthly_subscription_cost,
      icon: CreditCard,
      accent: 'text-violet-400 bg-violet-500/12',
    },
    {
      key: 'agents',
      title: locale === 'zh-CN' ? '运行中智能体' : 'Active Agents',
      metric: snapshot.metrics.active_agents,
      icon: Bot,
      accent: 'text-emerald-400 bg-emerald-500/12',
    },
    {
      key: 'tasks',
      title: locale === 'zh-CN' ? '今日完成任务' : 'Tasks Completed',
      metric: snapshot.metrics.completed_tasks_today,
      icon: CheckCircle2,
      accent: 'text-sky-400 bg-sky-500/12',
    },
  ];

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 pb-10">
      {/* Top Hero Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1.5 inline-flex items-center gap-2 rounded-full border border-indigo-500/25 bg-indigo-500/10 px-3 py-1 text-[11px] font-medium text-indigo-500 dark:text-indigo-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>
              {locale === 'zh-CN'
                ? 'Local-First · 127.0.0.1 认证通道 · SQLite WAL 已启用'
                : 'Local-First · 127.0.0.1 Authenticated · SQLite WAL'}
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">
            {locale === 'zh-CN' ? '智枢控制中心' : 'Nexus Command Overview'}
          </h1>
          <p className="mt-1 text-xs text-[var(--nx-text-secondary)]">
            {locale === 'zh-CN'
              ? `事件游标 #${snapshot.event_cursor} · 时区 ${snapshot.timezone} · 所有指标均标明真实来源与可信度`
              : `Event cursor #${snapshot.event_cursor} · TZ ${snapshot.timezone} · Verified provenance on every metric`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Time Range Switcher */}
          <div className="nx-surface-elevated inline-flex rounded-xl p-1">
            {(['24h', '7d', '30d'] as TimeRange[]).map((range) => (
              <button
                key={range}
                type="button"
                onClick={() => onChangeTimeRange(range)}
                className={`nx-mono rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                  snapshot.time_range === range
                    ? 'bg-indigo-500 text-white shadow-sm shadow-indigo-500/30'
                    : 'text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]'
                }`}
              >
                {range}
              </button>
            ))}
          </div>

          {/* Customize Cards */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setCustomizeOpen((v) => !v)}
              className="nx-card inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {locale === 'zh-CN' ? '自定义视图' : 'Customize'}
            </button>

            {customizeOpen && (
              <div className="nx-card absolute right-0 z-30 mt-2 w-60 rounded-2xl p-3 shadow-2xl">
                <div className="mb-2 text-xs font-semibold text-[var(--nx-text)]">
                  {locale === 'zh-CN' ? '显示仪表盘卡片（持久化保存）' : 'Dashboard Cards (Persisted)'}
                </div>
                <div className="space-y-1.5">
                  {cards.map((card) => (
                    <label
                      key={card.id}
                      className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-xs hover:bg-[var(--nx-surface-elevated)]"
                    >
                      <span className="text-[var(--nx-text-secondary)]">
                        {locale === 'zh-CN' ? CARD_LABELS[card.id]?.zh ?? card.id : CARD_LABELS[card.id]?.en ?? card.id}
                      </span>
                      <input
                        type="checkbox"
                        checked={card.visible}
                        onChange={() => onToggleCard(card.id)}
                        className="h-3.5 w-3.5 accent-indigo-500"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 1-Click Local Account Sync */}
          <button
            type="button"
            onClick={onSyncLocalAccounts}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-indigo-500/25 transition-colors hover:bg-indigo-400"
          >
            <Zap className="h-3.5 w-3.5" />
            {locale === 'zh-CN' ? '同步本机账号' : 'Sync Local Accounts'}
          </button>

          {/* Refresh */}
          <button
            type="button"
            onClick={onRefresh}
            className="nx-card inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-indigo-400' : ''}`} />
            {locale === 'zh-CN' ? '刷新' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Honest Data Integrity Banner */}
      {snapshot.alerts.length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-indigo-500/20 bg-gradient-to-r from-indigo-500/10 via-violet-500/5 to-transparent px-4 py-3.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[var(--nx-text)]">{snapshot.alerts[0]!.title}</div>
            <p className="mt-0.5 text-xs text-[var(--nx-text-secondary)]">{snapshot.alerts[0]!.description}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="shrink-0 rounded-lg border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-400 transition-colors hover:bg-indigo-500/25"
          >
            {locale === 'zh-CN' ? '系统诊断' : 'Diagnostics'}
          </button>
        </div>
      )}

      {/* KPI Row */}
      {isVisible('kpi_summary') && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {kpis.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.key} className="nx-card flex flex-col justify-between rounded-2xl p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--nx-text-secondary)]">{item.title}</span>
                  <div className={`flex h-7 w-7 items-center justify-center rounded-lg ${item.accent}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                </div>
                <div className="mt-4">
                  <div className="nx-mono text-2xl font-semibold tracking-tight text-[var(--nx-text)]">
                    {item.metric.value === null ? (
                      <span className="text-lg font-medium text-[var(--nx-text-muted)]">
                        {locale === 'zh-CN' ? '未知' : 'Unknown'}
                      </span>
                    ) : item.metric.unit === 'USD' ? (
                      `$${item.metric.value.toFixed(2)}`
                    ) : (
                      item.metric.value.toLocaleString()
                    )}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <MeasurementBadge metric={item.metric} locale={locale} />
                    <span className="truncate text-[10px] text-[var(--nx-text-muted)]" title={item.metric.reason}>
                      {item.metric.source_label}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Middle 2-Column Command Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Platform Connection Matrix */}
        {isVisible('platform_status') && (
          <div className="nx-card flex flex-col rounded-2xl p-5 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[var(--nx-text)]">
                  {locale === 'zh-CN' ? 'AI 平台连接状态' : 'AI Platform Connections'}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--nx-text-muted)]">
                  {locale === 'zh-CN'
                    ? `已连接 ${snapshot.connections.connected} / ${TARGET_PLATFORMS.length} · 所有平台将通过独立 Provider Adapter 接入`
                    : `${snapshot.connections.connected} / ${TARGET_PLATFORMS.length} connected · Modular Provider Adapters`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('usage')}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
              >
                {locale === 'zh-CN' ? '查看计划' : 'Roadmap'}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {TARGET_PLATFORMS.map((p) => {
                const matched = snapshot.connections.items.find((c) => c.provider === p.id);
                const isConnected = matched?.status === 'connected';
                return (
                  <div
                    key={p.id}
                    className="nx-surface-elevated flex items-center justify-between rounded-xl px-3.5 py-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-xs font-bold ${p.accent}`}
                      >
                        {p.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[var(--nx-text)]">
                          {matched?.account_label ?? p.name}
                        </div>
                        <div className="truncate text-[10px] text-[var(--nx-text-muted)]">
                          {isConnected
                            ? matched?.last_sync_at
                              ? `本机账号已同步 · ${new Date(matched.last_sync_at).toLocaleTimeString()}`
                              : '本机账号已连接'
                            : locale === 'zh-CN'
                              ? '未检测到本机登录或通过扩展观测'
                              : 'Not detected locally'}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`nx-mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        isConnected
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'border border-[var(--nx-border)] text-[var(--nx-text-muted)]'
                      }`}
                    >
                      {isConnected ? (locale === 'zh-CN' ? '已连接' : 'Live') : locale === 'zh-CN' ? '待接入' : 'Idle'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Live Local Event Bus Stream */}
        {isVisible('recent_activity') && (
          <div className="nx-card flex flex-col rounded-2xl p-5 lg:col-span-5">
            <div className="mb-4 flex items-center justify-between">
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

            <div className="flex-1 space-y-2 overflow-y-auto max-h-[260px] pr-1">
              {snapshot.recent_events.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--nx-text-muted)]">
                  {locale === 'zh-CN' ? '暂无本地事件' : 'No local events yet'}
                </div>
              ) : (
                snapshot.recent_events.map((ev) => (
                  <div
                    key={ev.event_id}
                    className="nx-surface-elevated flex items-start justify-between gap-3 rounded-xl px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="nx-mono text-[10px] text-indigo-400">#{ev.sequence}</span>
                        <span className="nx-mono truncate text-xs font-medium text-[var(--nx-text)]">{ev.type}</span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[var(--nx-text-muted)]">
                        {ev.subject.type}:{ev.subject.id}
                      </div>
                    </div>
                    <span className="nx-mono shrink-0 text-[10px] text-[var(--nx-text-muted)]">
                      {new Date(ev.occurred_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Honest Empty Trend Card */}
      {isVisible('usage_trend') && (
        <div className="nx-card rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--nx-text)]">
                {locale === 'zh-CN' ? 'Token 消耗趋势与模型分布' : 'Token Trend & Model Distribution'}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--nx-text-muted)]">
                {locale === 'zh-CN'
                  ? '严格遵循数据真实性约束：在接入真实平台数据源前不绘制虚构曲线。'
                  : 'Data integrity enforced: no fabricated charts before verified provider data arrives.'}
              </p>
            </div>
            <span className="nx-mono rounded-full border border-[var(--nx-border)] px-2.5 py-1 text-[11px] text-[var(--nx-text-muted)]">
              {snapshot.time_range} · {locale === 'zh-CN' ? '无实测样本' : 'No verified samples'}
            </span>
          </div>

          {snapshot.daily_trend.length > 0 ? (
            <div className="mt-4 h-44 w-full">
              <svg
                viewBox={`0 0 ${Math.max(snapshot.daily_trend.length * 64, 320)} 160`}
                className="h-full w-full overflow-visible"
              >
                <defs>
                  <linearGradient id="nxOvBar" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6366f1" stopOpacity="0.95" />
                    <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.35" />
                  </linearGradient>
                </defs>
                {(() => {
                  const maxVal = Math.max(1, ...snapshot.daily_trend.map((d) => d.total_tokens));
                  return snapshot.daily_trend.map((d, idx) => {
                    const h = Math.max(8, (d.total_tokens / maxVal) * 110);
                    const x = idx * 64 + 16;
                    const y = 132 - h;
                    return (
                      <g key={d.date}>
                        <rect x={x} y={y} width={34} height={h} rx={8} fill="url(#nxOvBar)" />
                        <text x={x + 17} y={y - 6} textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                          {d.total_tokens >= 1000 ? `${(d.total_tokens / 1000).toFixed(1)}K` : d.total_tokens}
                        </text>
                        <text x={x + 17} y={150} textAnchor="middle" fill="#64748b" fontSize="10" fontFamily="monospace">
                          {d.date.slice(5)}
                        </text>
                      </g>
                    );
                  });
                })()}
              </svg>
            </div>
          ) : (
            <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--nx-border-strong)] bg-[var(--nx-surface-elevated)]/40 py-10 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-400">
                <Database className="h-5 w-5" />
              </div>
              <p className="mt-3 text-xs font-medium text-[var(--nx-text)]">
                {locale === 'zh-CN' ? '暂无实测用量记录' : 'No Verified Telemetry Yet'}
              </p>
              <p className="mt-1 max-w-md text-[11px] text-[var(--nx-text-muted)]">
                {locale === 'zh-CN'
                  ? '前往「用量分析」添加本机 Claude Code / OpenRouter / API 连接，或导入官方 JSON/CSV 记录后，真实趋势图将立即呈现。'
                  : 'Go to Usage to add a connection or import official JSON/CSV records.'}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('usage')}
                className="mt-3 rounded-xl bg-indigo-500 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-400"
              >
                {locale === 'zh-CN' ? '前往配置数据源' : 'Configure Sources'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 8-Module Architecture Delivery Matrix */}
      {isVisible('module_matrix') && (
        <div className="nx-card rounded-2xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-[var(--nx-text)]">
                {locale === 'zh-CN' ? '八大核心模块交付状态' : '8-Module Delivery Status'}
              </h2>
            </div>
            <span className="text-[11px] text-[var(--nx-text-muted)]">
              {locale === 'zh-CN' ? '点击模块卡片可快速切换' : 'Click any module to inspect'}
            </span>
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
                  className="nx-surface-elevated group flex flex-col justify-between rounded-xl p-3.5 text-left transition-all hover:border-indigo-500/40 hover:bg-[var(--nx-surface-elevated)]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--nx-text)]">
                        {locale === 'zh-CN' ? meta.zh : meta.en}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          isImpl
                            ? 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-400'
                            : 'bg-slate-500/15 text-[var(--nx-text-muted)]'
                        }`}
                      >
                        {labelStatus(mod.status, locale)}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-[var(--nx-text-secondary)]">
                      {mod.note}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-[10px] text-[var(--nx-text-muted)]">
                    <span className="nx-mono">{mod.target_version}</span>
                    <Sparkles className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100 text-indigo-400" />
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
