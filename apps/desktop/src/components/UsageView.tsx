import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Coins,
  Gauge,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import type {
  ChargeRecord,
  ChargeType,
  ConnectionRecord,
  Locale,
  ProviderId,
  QuotaSnapshotRecord,
  TimeRange,
  UsageSummary,
} from '@nexus-ai/contracts';
import { getNexusApi } from '../lib/api';
import { labelMeasurement } from '../lib/i18n';

interface UsageViewProps {
  locale: Locale;
  timeRange: TimeRange;
  onChangeTimeRange: (range: TimeRange) => void;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onDataChanged: () => void;
}

type TabId = 'tokens' | 'costs' | 'quotas' | 'connections';

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

export const UsageView: React.FC<UsageViewProps> = ({
  locale,
  timeRange,
  onChangeTimeRange,
  onToast,
  onDataChanged,
}) => {
  const api = getNexusApi();
  const [tab, setTab] = useState<TabId>('tokens');
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [connections, setConnections] = useState<ConnectionRecord[]>([]);
  const [charges, setCharges] = useState<ChargeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  // Modals
  const [addConnOpen, setAddConnOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  // Add connection form (defaults to zero-API-key local ChatGPT / Codex account!)
  const [connProvider, setConnProvider] = useState<ProviderId>('openai');
  const [connSource, setConnSource] = useState('codex-local');
  const [connLabel, setConnLabel] = useState('本机 ChatGPT / Codex 账号');
  const [connKey, setConnKey] = useState('');
  const [connEndpoint, setConnEndpoint] = useState('');
  const [connLocalPath, setConnLocalPath] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Import form
  const [importText, setImportText] = useState('');
  const [importProvider, setImportProvider] = useState('openai');

  // Quick charge form
  const [chgProvider, setChgProvider] = useState('openai');
  const [chgType, setChgType] = useState<ChargeType>('subscription');
  const [chgAmount, setChgAmount] = useState('20.00');
  const [chgCurrency, setChgCurrency] = useState('USD');
  const [chgNote, setChgNote] = useState('');

  // Quick quota form
  const [qProvider, setQProvider] = useState('anthropic');
  const [qScope, setQScope] = useState('Claude Pro');
  const [qWindowId, setQWindowId] = useState('5h');
  const [qUnit, setQUnit] = useState('messages');
  const [qLimit, setQLimit] = useState('45');
  const [qUsed, setQUsed] = useState('12');
  const [qResetHours, setQResetHours] = useState('4');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sum, conns, chgs] = await Promise.all([
        api.getUsageSummary(timeRange),
        api.listConnections(),
        api.listCharges(),
      ]);
      setSummary(sum);
      setConnections(conns.items);
      setCharges(chgs.items);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load usage data', 'error');
    } finally {
      setLoading(false);
    }
  }, [api, timeRange, onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleProviderPresetChange = (preset: string) => {
    switch (preset) {
      case 'codex-local':
        setConnProvider('openai');
        setConnSource('codex-local');
        setConnLabel('本机 ChatGPT / Codex 账号');
        setConnEndpoint('');
        break;
      case 'claude-code':
        setConnProvider('anthropic');
        setConnSource('claude-code');
        setConnLabel('本机 Claude Code 账号');
        setConnEndpoint('');
        break;
      case 'gemini-local':
        setConnProvider('google');
        setConnSource('gemini-local');
        setConnLabel('本机 Gemini / Antigravity 账号');
        setConnEndpoint('');
        break;
      case 'openrouter':
        setConnProvider('openrouter');
        setConnSource('api');
        setConnLabel('OpenRouter API');
        setConnEndpoint('https://openrouter.ai/api/v1');
        break;
      case 'openai':
        setConnProvider('openai');
        setConnSource('api');
        setConnLabel('OpenAI API');
        setConnEndpoint('https://api.openai.com/v1');
        break;
      case 'anthropic':
        setConnProvider('anthropic');
        setConnSource('api');
        setConnLabel('Anthropic API');
        setConnEndpoint('https://api.anthropic.com/v1');
        break;
      case 'google':
        setConnProvider('google');
        setConnSource('gemini-api');
        setConnLabel('Google Gemini API');
        setConnEndpoint('https://generativelanguage.googleapis.com/v1beta');
        break;
      case 'deepseek':
        setConnProvider('deepseek');
        setConnSource('api');
        setConnLabel('DeepSeek API');
        setConnEndpoint('https://api.deepseek.com/v1');
        break;
      default:
        setConnProvider('openai-compatible');
        setConnSource('api');
        setConnLabel('自定义兼容端点');
        setConnEndpoint('');
    }
  };

  const handleCreateConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.createConnection({
        provider: connProvider,
        source: connSource,
        account_label: connLabel.trim() || connProvider,
        endpoint_url: connEndpoint.trim() || null,
        api_key: connKey.trim() || null,
        local_path: connLocalPath.trim() || null,
      });
      onToast(`${res.connection.account_label}：${res.probe_detail}`, res.connection.status === 'connected' ? 'success' : 'info');
      setAddConnOpen(false);
      setConnKey('');
      await loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to add connection', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSync = async (id: string) => {
    setSyncingId(id);
    try {
      const res = await api.syncConnection(id);
      onToast(res.detail, 'success');
      await loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Sync failed', 'error');
    } finally {
      setSyncingId(null);
    }
  };

  const handleDiscoverLocal = async () => {
    setLoading(true);
    try {
      const res = await api.discoverLocalAccounts();
      onToast(
        res.details.length > 0
          ? res.details.join(' · ')
          : `已扫描 ${res.synced_connections} 个本机账号`,
        'success',
      );
      await loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Local account scan failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteConnection = async (id: string) => {
    try {
      await api.deleteConnection(id);
      onToast(locale === 'zh-CN' ? '已删除连接并清除受保护凭据' : 'Connection deleted', 'info');
      await loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importText.trim()) return;
    setSubmitting(true);
    try {
      const res = await api.importUsage({ raw_text: importText, provider: importProvider });
      onToast(
        locale === 'zh-CN'
          ? `导入完成：新增 ${res.inserted} 条，去重跳过 ${res.duplicates} 条`
          : `Imported ${res.inserted} records (${res.duplicates} duplicates skipped)`,
        'success',
      );
      setImportOpen(false);
      setImportText('');
      await loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Import failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createCharge({
        account_id: 'acct_manual',
        provider: chgProvider,
        charge_type: chgType,
        amount: chgType === 'refund' && !chgAmount.startsWith('-') ? `-${chgAmount}` : chgAmount,
        currency: chgCurrency,
        measurement: 'manual',
        note: chgNote.trim() || null,
      });
      onToast(locale === 'zh-CN' ? '费用记录已入账' : 'Charge recorded', 'success');
      setChgNote('');
      await loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to record charge', 'error');
    }
  };

  const handleAddQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const resetAt =
        qResetHours && Number(qResetHours) > 0
          ? new Date(Date.now() + Number(qResetHours) * 3600_000).toISOString()
          : null;
      await api.createQuota({
        account_id: `acct_${qProvider}`,
        provider: qProvider,
        quota_scope: qScope.trim() || qProvider,
        window_id: qWindowId,
        window_type: qWindowId === '5h' ? 'rolling' : 'fixed',
        unit: qUnit,
        limit_value: qLimit ? Number(qLimit) : null,
        used_value: qUsed ? Number(qUsed) : null,
        reset_at: resetAt,
        measurement: 'observed',
        source_label: '用户观测登记',
      });
      onToast(locale === 'zh-CN' ? '额度快照已记录' : 'Quota snapshot saved', 'success');
      await loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save quota', 'error');
    }
  };

  const maxDailyTokens = Math.max(1, ...(summary?.daily_trend.map((d) => d.total_tokens) ?? [1]));

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">
            {locale === 'zh-CN' ? 'AI 使用量与费用中心' : 'Usage Intelligence'}
          </h1>
          <p className="mt-1 text-xs text-[var(--nx-text-secondary)]">
            {locale === 'zh-CN'
              ? '统一 Token 分析 · API 与订阅分离核算 · 多窗口额度监控 · DPAPI 加密连接'
              : 'Unified Token Analytics · Separated Actual vs Estimated Cost · Quota Monitor'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="nx-surface-elevated inline-flex rounded-xl p-1">
            {(['24h', '7d', '30d'] as TimeRange[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onChangeTimeRange(r)}
                className={`nx-mono rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                  timeRange === r
                    ? 'bg-indigo-500 text-white shadow-sm shadow-indigo-500/30'
                    : 'text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void handleDiscoverLocal()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-emerald-500/25 hover:bg-emerald-400"
          >
            <Zap className="h-3.5 w-3.5" />
            {locale === 'zh-CN' ? '一键同步本机账号' : 'Sync Local Accounts'}
          </button>

          <button
            type="button"
            onClick={() => setAddConnOpen(true)}
            className="nx-card inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--nx-text)] hover:border-indigo-500/40"
          >
            <Plus className="h-3.5 w-3.5 text-indigo-400" />
            {locale === 'zh-CN' ? '手动添加来源' : 'Add Source'}
          </button>

          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="nx-card inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]"
          >
            <Upload className="h-3.5 w-3.5" />
            {locale === 'zh-CN' ? '导入 JSON / CSV' : 'Import'}
          </button>

          <button
            type="button"
            onClick={() => void loadAll()}
            className="nx-card rounded-xl p-1.5 text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-indigo-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[var(--nx-border)] pb-3">
        {(
          [
            { id: 'tokens', zh: 'Token 分析', en: 'Token Analytics', icon: BarChart3 },
            { id: 'costs', zh: '费用对账', en: 'Cost Accounting', icon: Coins },
            { id: 'quotas', zh: '额度监控', en: 'Quota Monitor', icon: Gauge },
            { id: 'connections', zh: `数据源与连接 (${connections.length})`, en: `Connections (${connections.length})`, icon: Link2 },
          ] as Array<{ id: TabId; zh: string; en: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition-all ${
                active
                  ? 'bg-indigo-500/15 text-indigo-400 shadow-[inset_0_0_0_1px_rgba(99,102,241,0.3)]'
                  : 'text-[var(--nx-text-secondary)] hover:bg-[var(--nx-surface-elevated)] hover:text-[var(--nx-text)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {locale === 'zh-CN' ? t.zh : t.en}
            </button>
          );
        })}
      </div>

      {/* TAB 1: TOKEN ANALYTICS */}
      {tab === 'tokens' && summary && (
        <div className="space-y-5">
          {/* Breakdown KPI Row */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            {[
              {
                label: locale === 'zh-CN' ? '有效总 Tokens' : 'Total Tokens',
                val: summary.totals.total_tokens !== null ? formatCompact(summary.totals.total_tokens) : locale === 'zh-CN' ? '未知' : 'Unknown',
                sub: `${summary.totals.request_count} reqs`,
                badge: labelMeasurement(summary.totals.measurement, locale),
              },
              {
                label: 'Input Tokens',
                val: summary.totals.request_count > 0 ? formatCompact(summary.totals.input_tokens) : '—',
                sub: 'Prompt / Context',
                badge: summary.totals.request_count > 0 ? '实测' : '未知',
              },
              {
                label: 'Output Tokens',
                val: summary.totals.request_count > 0 ? formatCompact(summary.totals.output_tokens) : '—',
                sub: 'Completion',
                badge: summary.totals.request_count > 0 ? '实测' : '未知',
              },
              {
                label: 'Cache Tokens',
                val: summary.totals.request_count > 0 ? formatCompact(summary.totals.cache_tokens) : '—',
                sub: 'Read + Write',
                badge: summary.totals.request_count > 0 ? '单列' : '未知',
              },
              {
                label: 'Reasoning Tokens',
                val: summary.totals.reasoning_tokens !== null ? formatCompact(summary.totals.reasoning_tokens) : locale === 'zh-CN' ? '未知' : 'Unknown',
                sub: locale === 'zh-CN' ? '仅来源提供时统计' : 'Only when reported',
                badge: summary.totals.reasoning_tokens !== null ? '实测' : '未知',
              },
            ].map((c) => (
              <div key={c.label} className="nx-card rounded-2xl p-4">
                <div className="flex items-center justify-between text-[11px] text-[var(--nx-text-secondary)]">
                  <span>{c.label}</span>
                  <span className="rounded-full bg-indigo-500/12 px-2 py-0.5 text-[10px] text-indigo-400">{c.badge}</span>
                </div>
                <div className="nx-mono mt-3 text-2xl font-semibold text-[var(--nx-text)]">{c.val}</div>
                <div className="mt-1 text-[10px] text-[var(--nx-text-muted)]">{c.sub}</div>
              </div>
            ))}
          </div>

          {/* Daily Token Trend SVG Chart */}
          <div className="nx-card rounded-2xl p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[var(--nx-text)]">
                  {locale === 'zh-CN' ? '每日 Token 消耗趋势' : 'Daily Token Consumption'}
                </h2>
                <p className="text-[11px] text-[var(--nx-text-muted)]">
                  {locale === 'zh-CN' ? `时间范围 ${timeRange} · 时区 ${summary.timezone}` : `Range ${timeRange} · TZ ${summary.timezone}`}
                </p>
              </div>
              <Activity className="h-4 w-4 text-indigo-400" />
            </div>

            {summary.daily_trend.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--nx-border-strong)] py-12 text-center">
                <p className="text-xs font-medium text-[var(--nx-text)]">
                  {locale === 'zh-CN' ? '当前时间范围内暂无实测用量记录' : 'No verified usage records in this range'}
                </p>
                <p className="mt-1 text-[11px] text-[var(--nx-text-muted)]">
                  {locale === 'zh-CN'
                    ? '点击右上角「添加数据源」扫描本机 Claude Code 日志，或点击「导入 JSON / CSV」导入官方导出。'
                    : 'Add a local Claude Code connection or import official JSON/CSV usage exports.'}
                </p>
              </div>
            ) : (
              <div className="h-52 w-full">
                <svg viewBox={`0 0 ${Math.max(summary.daily_trend.length * 64, 320)} 180`} className="h-full w-full overflow-visible">
                  <defs>
                    <linearGradient id="nxBarGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6366f1" stopOpacity="0.95" />
                      <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.35" />
                    </linearGradient>
                  </defs>
                  {summary.daily_trend.map((d, idx) => {
                    const barHeight = Math.max(8, (d.total_tokens / maxDailyTokens) * 125);
                    const x = idx * 64 + 16;
                    const y = 148 - barHeight;
                    return (
                      <g key={d.date}>
                        <rect x={x} y={y} width={34} height={barHeight} rx={8} fill="url(#nxBarGrad)" />
                        <text x={x + 17} y={y - 6} textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                          {formatCompact(d.total_tokens)}
                        </text>
                        <text x={x + 17} y={168} textAnchor="middle" fill="#64748b" fontSize="10" fontFamily="monospace">
                          {d.date.slice(5)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </div>

          {/* Provider Share + Model Leaderboard */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="nx-card rounded-2xl p-5 lg:col-span-5">
              <h3 className="mb-4 text-sm font-semibold text-[var(--nx-text)]">
                {locale === 'zh-CN' ? '平台使用占比' : 'Share by Provider'}
              </h3>
              {summary.by_provider.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--nx-text-muted)]">暂无数据</div>
              ) : (
                <div className="space-y-3">
                  {summary.by_provider.map((p) => {
                    const pct = summary.totals.total_tokens
                      ? Math.round((p.total_tokens / summary.totals.total_tokens) * 100)
                      : 0;
                    return (
                      <div key={p.provider} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium capitalize text-[var(--nx-text)]">{p.provider}</span>
                          <span className="nx-mono text-[11px] text-[var(--nx-text-secondary)]">
                            {formatCompact(p.total_tokens)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--nx-surface-elevated)]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="nx-card rounded-2xl p-5 lg:col-span-7">
              <h3 className="mb-4 text-sm font-semibold text-[var(--nx-text)]">
                {locale === 'zh-CN' ? '模型消耗排行（含独立估算价）' : 'Model Leaderboard'}
              </h3>
              {summary.by_model.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--nx-text-muted)]">暂无数据</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--nx-border)] text-[10px] uppercase text-[var(--nx-text-muted)]">
                        <th className="pb-2">Model</th>
                        <th className="pb-2">Reqs</th>
                        <th className="pb-2">Input / Output</th>
                        <th className="pb-2 text-right">Est. USD (估算)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--nx-border)]">
                      {summary.by_model.map((m) => (
                        <tr key={`${m.provider}:${m.model}`}>
                          <td className="py-2.5">
                            <div className="nx-mono font-medium text-[var(--nx-text)]">{m.model}</div>
                            <div className="text-[10px] capitalize text-[var(--nx-text-muted)]">{m.provider}</div>
                          </td>
                          <td className="nx-mono py-2.5 text-[var(--nx-text-secondary)]">{m.request_count}</td>
                          <td className="nx-mono py-2.5 text-[var(--nx-text-secondary)]">
                            {formatCompact(m.input_tokens)} / {formatCompact(m.output_tokens)}
                          </td>
                          <td className="nx-mono py-2.5 text-right text-amber-400">
                            {m.estimated_cost_usd ? `$${m.estimated_cost_usd}` : '未知'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: COST ACCOUNTING */}
      {tab === 'costs' && summary && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-8">
            {/* Separated Cost Cards by Currency */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {summary.costs_by_currency.length === 0 ? (
                <div className="nx-card col-span-2 rounded-2xl p-6 text-center text-xs text-[var(--nx-text-muted)]">
                  尚未登记订阅费用或 API 账单。右侧可快速登记真实支出，订阅与 API 费用将严格分栏核算。
                </div>
              ) : (
                summary.costs_by_currency.map((c) => (
                  <div key={c.currency} className="nx-card rounded-2xl p-5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--nx-text)]">
                        {locale === 'zh-CN' ? '已确认总支出' : 'Confirmed Spend'} ({c.currency})
                      </span>
                      <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] text-emerald-400">
                        实付口径
                      </span>
                    </div>
                    <div className="nx-mono mt-2 text-3xl font-semibold text-[var(--nx-text)]">
                      {c.currency === 'USD' ? '$' : ''}
                      {c.confirmed_total}
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-2 text-[11px]">
                      <div className="nx-surface-elevated rounded-lg p-2">
                        <div className="text-[10px] text-[var(--nx-text-muted)]">订阅实付</div>
                        <div className="nx-mono mt-0.5 font-semibold text-[var(--nx-text)]">{c.subscription_actual}</div>
                      </div>
                      <div className="nx-surface-elevated rounded-lg p-2">
                        <div className="text-[10px] text-[var(--nx-text-muted)]">API 入账</div>
                        <div className="nx-mono mt-0.5 font-semibold text-[var(--nx-text)]">{c.api_actual}</div>
                      </div>
                      <div className="nx-surface-elevated rounded-lg p-2">
                        <div className="text-[10px] text-[var(--nx-text-muted)]">退款/调整</div>
                        <div className="nx-mono mt-0.5 font-semibold text-emerald-400">{c.refunds_and_adjustments}</div>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between rounded-xl border border-amber-500/20 bg-amber-500/8 px-3 py-2 text-xs">
                      <span className="text-amber-400">独立估算栏（不计入实付）</span>
                      <span className="nx-mono font-semibold text-amber-300">
                        {c.estimated_api_cost ? `$${c.estimated_api_cost}` : '未知'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Charges Ledger */}
            <div className="nx-card rounded-2xl p-5">
              <h3 className="mb-3 text-sm font-semibold text-[var(--nx-text)]">
                {locale === 'zh-CN' ? '费用账本明细' : 'Charges Ledger'}
              </h3>
              {charges.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--nx-text-muted)]">暂无费用记录</div>
              ) : (
                <div className="space-y-2">
                  {charges.map((ch) => (
                    <div key={ch.id} className="nx-surface-elevated flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs">
                      <div>
                        <span className="font-semibold capitalize text-[var(--nx-text)]">{ch.provider}</span>
                        <span className="ml-2 rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-400">
                          {ch.charge_type}
                        </span>
                        {ch.note && <span className="ml-2 text-[var(--nx-text-muted)]">{ch.note}</span>}
                      </div>
                      <div className="nx-mono font-semibold text-[var(--nx-text)]">
                        {ch.amount} {ch.currency}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Record Charge Form */}
          <form onSubmit={(e) => void handleAddCharge(e)} className="nx-card h-fit space-y-3 rounded-2xl p-5 lg:col-span-4">
            <h3 className="text-sm font-semibold text-[var(--nx-text)]">
              {locale === 'zh-CN' ? '登记订阅 / API 账单 / 退款' : 'Record Charge'}
            </h3>
            <div className="space-y-2 text-xs">
              <label className="block text-[var(--nx-text-secondary)]">平台</label>
              <select
                value={chgProvider}
                onChange={(e) => setChgProvider(e.target.value)}
                className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
              >
                <option value="openai">OpenAI / ChatGPT</option>
                <option value="anthropic">Anthropic / Claude</option>
                <option value="google">Google / Gemini</option>
                <option value="cursor">Cursor</option>
                <option value="deepseek">DeepSeek</option>
                <option value="openrouter">OpenRouter</option>
              </select>

              <label className="block text-[var(--nx-text-secondary)]">费用类别</label>
              <select
                value={chgType}
                onChange={(e) => setChgType(e.target.value as ChargeType)}
                className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
              >
                <option value="subscription">订阅实付 (Subscription)</option>
                <option value="api_actual">API 实际入账 (API Actual)</option>
                <option value="refund">退款冲正 (Refund)</option>
                <option value="adjustment">账单调整 (Adjustment)</option>
              </select>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">金额</label>
                  <input
                    value={chgAmount}
                    onChange={(e) => setChgAmount(e.target.value)}
                    required
                    className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">币种</label>
                  <select
                    value={chgCurrency}
                    onChange={(e) => setChgCurrency(e.target.value)}
                    className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  >
                    <option value="USD">USD</option>
                    <option value="CNY">CNY</option>
                    <option value="EUR">EUR</option>
                  </select>
                </div>
              </div>

              <label className="block text-[var(--nx-text-secondary)]">备注（可选）</label>
              <input
                value={chgNote}
                onChange={(e) => setChgNote(e.target.value)}
                placeholder="例如：ChatGPT Plus 月费"
                className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
              />
            </div>

            <button
              type="submit"
              className="w-full rounded-xl bg-indigo-500 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
            >
              保存到费用账本
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: QUOTA MONITOR */}
      {tab === 'quotas' && summary && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-8">
            {summary.quotas.length === 0 ? (
              <div className="nx-card col-span-2 rounded-2xl p-8 text-center text-xs text-[var(--nx-text-muted)]">
                暂无额度快照。OpenRouter 连接可自动同步真实额度，也可在右侧登记 ChatGPT / Claude 5 小时或每周窗口观测值。
              </div>
            ) : (
              summary.quotas.map((q: QuotaSnapshotRecord) => (
                <div key={q.id} className="nx-card rounded-2xl p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[var(--nx-text)]">{q.quota_scope}</div>
                      <div className="nx-mono mt-0.5 text-[11px] text-[var(--nx-text-muted)]">
                        {q.provider} · 窗口 {q.window_id} ({q.window_type})
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        q.stale
                          ? 'bg-amber-500/15 text-amber-400'
                          : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {q.stale ? '快照已过期' : labelMeasurement(q.measurement, locale)}
                    </span>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-end justify-between text-xs">
                      <span className="nx-mono font-semibold text-[var(--nx-text)]">
                        {q.remaining_value !== null ? `剩余 ${q.remaining_value} ${q.unit}` : '剩余：未知'}
                      </span>
                      <span className="nx-mono text-[var(--nx-text-muted)]">
                        {q.used_value ?? '?'} / {q.limit_value ?? '?'}
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--nx-surface-elevated)]">
                      <div
                        className={`h-full rounded-full ${
                          (q.percent_used ?? 0) >= 85
                            ? 'bg-rose-500'
                            : 'bg-gradient-to-r from-indigo-500 to-emerald-400'
                        }`}
                        style={{ width: `${Math.min(100, q.percent_used ?? 0)}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-3 space-y-1 text-[11px] text-[var(--nx-text-secondary)]">
                    <div>
                      重置时间：{q.reset_at ? new Date(q.reset_at).toLocaleString() : '未知'}
                    </div>
                    {q.burn_rate_per_hour !== null && (
                      <div className="text-amber-400">
                        消耗速率：{q.burn_rate_per_hour} {q.unit}/h
                        {q.predicted_exhaust_at ? ` · 预计耗尽 ${new Date(q.predicted_exhaust_at).toLocaleTimeString()}` : ''}
                      </div>
                    )}
                    {q.stale && (
                      <div className="flex items-center gap-1 text-amber-400">
                        <AlertTriangle className="h-3 w-3" />
                        数据超过 6 小时，已暂停耗尽预测
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Record Quota Observation Form */}
          <form onSubmit={(e) => void handleAddQuota(e)} className="nx-card h-fit space-y-3 rounded-2xl p-5 lg:col-span-4">
            <h3 className="text-sm font-semibold text-[var(--nx-text)]">登记额度窗口快照</h3>
            <div className="space-y-2 text-xs">
              <label className="block text-[var(--nx-text-secondary)]">平台</label>
              <select
                value={qProvider}
                onChange={(e) => setQProvider(e.target.value)}
                className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
              >
                <option value="anthropic">Claude</option>
                <option value="openai">ChatGPT / Codex</option>
                <option value="cursor">Cursor</option>
                <option value="google">Gemini</option>
              </select>

              <label className="block text-[var(--nx-text-secondary)]">额度池名称</label>
              <input
                value={qScope}
                onChange={(e) => setQScope(e.target.value)}
                className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
              />

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">时间窗口</label>
                  <select
                    value={qWindowId}
                    onChange={(e) => setQWindowId(e.target.value)}
                    className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  >
                    <option value="5h">5 小时窗口</option>
                    <option value="weekly">每周窗口</option>
                    <option value="monthly">每月窗口</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">单位</label>
                  <input
                    value={qUnit}
                    onChange={(e) => setQUnit(e.target.value)}
                    className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">已用</label>
                  <input
                    value={qUsed}
                    onChange={(e) => setQUsed(e.target.value)}
                    className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-2.5 py-2 text-[var(--nx-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">上限</label>
                  <input
                    value={qLimit}
                    onChange={(e) => setQLimit(e.target.value)}
                    className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-2.5 py-2 text-[var(--nx-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">重置(h)</label>
                  <input
                    value={qResetHours}
                    onChange={(e) => setQResetHours(e.target.value)}
                    className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-2.5 py-2 text-[var(--nx-text)]"
                  />
                </div>
              </div>
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-indigo-500 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
            >
              记录快照（再次记录可计算速率）
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: CONNECTIONS & ADAPTERS */}
      {tab === 'connections' && (
        <div className="space-y-4">
          {connections.length === 0 ? (
            <div className="nx-card flex flex-col items-center justify-center rounded-2xl py-14 text-center">
              <KeyRound className="h-8 w-8 text-indigo-400" />
              <div className="mt-3 text-sm font-semibold text-[var(--nx-text)]">尚未配置任何数据源连接</div>
              <p className="mt-1 max-w-md text-xs text-[var(--nx-text-muted)]">
                支持添加本机 Claude Code 日志扫描（免密钥）或 OpenRouter / OpenAI / Anthropic / Gemini / DeepSeek API Key（通过 Windows DPAPI 加密存储）。
              </p>
              <button
                type="button"
                onClick={() => setAddConnOpen(true)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
              >
                <Plus className="h-3.5 w-3.5" />
                添加第一个数据源
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {connections.map((c) => (
                <div key={c.id} className="nx-card flex flex-col justify-between rounded-2xl p-5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-[var(--nx-text)]">{c.account_label}</div>
                        <div className="nx-mono mt-0.5 text-[11px] text-[var(--nx-text-muted)]">
                          {c.provider} · {c.source} {c.has_secret ? '· DPAPI 已加密' : ''}
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium ${
                          c.status === 'connected'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : c.status === 'needs_auth'
                              ? 'bg-amber-500/15 text-amber-400'
                              : 'bg-rose-500/15 text-rose-400'
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {(['usage', 'cost', 'quota', 'models'] as const).map((cap) => (
                        <span
                          key={cap}
                          className={`nx-mono rounded-md px-2 py-0.5 text-[10px] ${
                            c.capabilities[cap] === 'available'
                              ? 'bg-emerald-500/12 text-emerald-400'
                              : 'bg-[var(--nx-surface-elevated)] text-[var(--nx-text-muted)]'
                          }`}
                        >
                          {cap}:{c.capabilities[cap]}
                        </span>
                      ))}
                    </div>

                    {c.last_error && (
                      <div className="mt-2.5 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-400">
                        {c.last_error}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-[var(--nx-border)] pt-3">
                    <span className="nx-mono text-[10px] text-[var(--nx-text-muted)]">
                      {c.last_sync_at ? `上次同步 ${new Date(c.last_sync_at).toLocaleTimeString()}` : '尚未同步'}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={syncingId === c.id}
                        onClick={() => void handleSync(c.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 px-2.5 py-1 text-xs font-medium text-indigo-400 hover:bg-indigo-500/25 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${syncingId === c.id ? 'animate-spin' : ''}`} />
                        同步
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteConnection(c.id)}
                        className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL: Add Connection */}
      {addConnOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form onSubmit={(e) => void handleCreateConnection(e)} className="nx-card w-full max-w-md space-y-4 rounded-3xl p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--nx-text)]">添加 AI 数据源连接</h3>
              <button type="button" onClick={() => setAddConnOpen(false)} className="text-[var(--nx-text-muted)] hover:text-[var(--nx-text)]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[var(--nx-text-secondary)]">数据源类型（优先推荐免密钥本机账号）</label>
                <select
                  onChange={(e) => handleProviderPresetChange(e.target.value)}
                  defaultValue="codex-local"
                  className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                >
                  <optgroup label="免 API Key · 直接读取本机已登录账号">
                    <option value="codex-local">ChatGPT / Codex 本机账号（含 5h 与每周真实订阅额度）</option>
                    <option value="claude-code">Claude Code 本机账号（项目会话日志）</option>
                    <option value="gemini-local">Google Gemini / Antigravity 本机账号</option>
                  </optgroup>
                  <optgroup label="可选 · 按量计费 API 密钥连接">
                    <option value="openrouter">OpenRouter API（Key 额度同步）</option>
                    <option value="openai">OpenAI API</option>
                    <option value="anthropic">Anthropic API</option>
                    <option value="google">Google Gemini API</option>
                    <option value="deepseek">DeepSeek API</option>
                    <option value="custom">自定义 OpenAI 兼容端点</option>
                  </optgroup>
                </select>
              </div>

              <div>
                <label className="block text-[var(--nx-text-secondary)]">连接名称</label>
                <input
                  value={connLabel}
                  onChange={(e) => setConnLabel(e.target.value)}
                  required
                  className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                />
              </div>

              {connSource === 'codex-local' || connSource === 'claude-code' || connSource === 'gemini-local' ? (
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">
                    本机目录（留空自动读取默认用户目录下的 .codex / .claude / .gemini）
                  </label>
                  <input
                    value={connLocalPath}
                    onChange={(e) => setConnLocalPath(e.target.value)}
                    placeholder="留空自动识别当前 Windows 用户账号目录"
                    className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-[var(--nx-text-secondary)]">API Key（将使用 Windows DPAPI 加密存储）</label>
                    <input
                      type="password"
                      value={connKey}
                      onChange={(e) => setConnKey(e.target.value)}
                      placeholder="sk-..."
                      className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[var(--nx-text-secondary)]">API Endpoint（可选）</label>
                    <input
                      value={connEndpoint}
                      onChange={(e) => setConnEndpoint(e.target.value)}
                      className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddConnOpen(false)}
                className="nx-surface-elevated rounded-xl px-4 py-2 text-xs text-[var(--nx-text-secondary)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
              >
                {submitting ? '探测并保存中...' : '测试连接并保存'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Import JSON / CSV */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form onSubmit={(e) => void handleImport(e)} className="nx-card w-full max-w-lg space-y-4 rounded-3xl p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--nx-text)]">导入官方 JSON / CSV 用量记录</h3>
              <button type="button" onClick={() => setImportOpen(false)} className="text-[var(--nx-text-muted)] hover:text-[var(--nx-text)]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <label className="block text-[var(--nx-text-secondary)]">默认平台</label>
              <select
                value={importProvider}
                onChange={(e) => setImportProvider(e.target.value)}
                className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
              >
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic</option>
                <option value="google">Google Gemini</option>
                <option value="deepseek">DeepSeek</option>
              </select>

              <label className="block text-[var(--nx-text-secondary)]">
                粘贴 JSON 数组或 CSV（支持自动按 source_record_id 去重）
              </label>
              <textarea
                rows={8}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={'provider,model,timestamp,input_tokens,output_tokens,cache_tokens,source_record_id\nopenai,gpt-4o,2026-12-15T10:00:00Z,12000,3500,8000,req_001'}
                className="nx-surface-elevated nx-mono w-full rounded-xl p-3 text-[11px] text-[var(--nx-text)]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="nx-surface-elevated rounded-xl px-4 py-2 text-xs text-[var(--nx-text-secondary)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
              >
                {submitting ? '导入中...' : '解析并去重入库'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
