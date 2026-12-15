import React, { useCallback, useEffect, useId, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  Layers,
  ReceiptText,
  RefreshCw,
  Zap,
} from 'lucide-react';
import type {
  CompanyTelemetrySummary,
  Locale,
  TelemetryDashboardData,
  TimeRange,
} from '@nexus-ai/contracts';
import { getNexusApi } from '../lib/api';

interface TelemetryBoardProps {
  locale: Locale;
  timeRange: TimeRange;
  onChangeTimeRange: (range: TimeRange) => void;
  onSyncLocalAccounts: () => Promise<void>;
  syncing?: boolean;
}

type HeatmapMode = 'tokens' | 'requests' | 'cost';

const DONUT_COLORS = ['#3B82F6', '#EAB308', '#22C55E', '#A855F7', '#EC4899', '#06B6D4'];

const COMPANY_THEME: Record<
  string,
  { dot: string; ring: string; badgeBg: string; badgeText: string; shortName: string }
> = {
  openai: {
    dot: 'bg-emerald-400',
    ring: 'border-emerald-500/50 bg-emerald-500/8',
    badgeBg: 'bg-emerald-500/15',
    badgeText: 'text-emerald-300',
    shortName: 'OpenAI (ChatGPT / Codex)',
  },
  google: {
    dot: 'bg-sky-400',
    ring: 'border-sky-500/50 bg-sky-500/8',
    badgeBg: 'bg-sky-500/15',
    badgeText: 'text-sky-300',
    shortName: 'Google (Gemini)',
  },
  anthropic: {
    dot: 'bg-amber-400',
    ring: 'border-amber-500/50 bg-amber-500/8',
    badgeBg: 'bg-amber-500/15',
    badgeText: 'text-amber-300',
    shortName: 'Anthropic (Claude)',
  },
  deepseek: {
    dot: 'bg-violet-400',
    ring: 'border-violet-500/50 bg-violet-500/8',
    badgeBg: 'bg-violet-500/15',
    badgeText: 'text-violet-300',
    shortName: 'DeepSeek',
  },
};

export function formatTokensHuman(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}K`;
  return n.toLocaleString();
}

function VioletSparkline({ series }: { series: number[] }) {
  const gradId = useId();
  const pts = series.length > 1 ? series : [0, 0];
  const maxVal = Math.max(1, ...pts);
  const w = 300;
  const h = 44;
  const padY = 4;

  const coords = pts.map((val, idx) => {
    const x = (idx / (pts.length - 1)) * w;
    const y = h - padY - (val / maxVal) * (h - padY * 2 - 4);
    return { x, y };
  });

  const linePath = coords.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${w},${h} L0,${h} Z`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-11 w-full overflow-visible">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8B5CF6" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke="#8B5CF6"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MultiSegmentDonut({
  centerTitle,
  centerSub,
  segments,
}: {
  centerTitle: string;
  centerSub: string;
  segments: Array<{ label: string; valueText: string; percent: number; color: string }>;
}) {
  const size = 144;
  const strokeWidth = 13;
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;

  let cumulativePercent = 0;

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row">
      <div className="relative flex h-36 w-36 shrink-0 items-center justify-center">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="rgba(167, 139, 250, 0.1)"
            strokeWidth={strokeWidth}
          />
          {segments.map((seg) => {
            const pct = Math.max(0, seg.percent);
            const dash = (pct / 100) * circumference;
            const offset = -((cumulativePercent / 100) * circumference);
            cumulativePercent += pct;
            if (pct <= 0) return null;
            return (
              <circle
                key={seg.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${Math.max(1, dash - 1.5)} ${circumference}`}
                strokeDashoffset={offset}
                strokeLinecap="butt"
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <div className="nx-mono text-lg font-bold tracking-tight text-[var(--nx-text)]">{centerTitle}</div>
          <div className="mt-0.5 text-[11px] text-[var(--nx-text-secondary)]">{centerSub}</div>
        </div>
      </div>

      <div className="min-w-0 flex-1 space-y-2.5 w-full">
        {segments.length === 0 ? (
          <div className="text-xs text-[var(--nx-text-muted)]">当前筛选条件下暂无模型分布记录</div>
        ) : (
          segments.map((seg) => (
            <div key={seg.label} className="flex items-center justify-between gap-3 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: seg.color }} />
                <span className="nx-mono truncate text-[var(--nx-text)]">{seg.label}</span>
              </div>
              <div className="nx-mono flex shrink-0 items-center gap-3">
                <span className="font-semibold text-[var(--nx-text)]">{seg.valueText}</span>
                <span className="w-11 text-right text-[var(--nx-text-muted)]">{seg.percent.toFixed(1)}%</span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function heatmapCellColor(intensity: number): string {
  if (intensity <= 0) return 'rgba(255, 255, 255, 0.045)';
  if (intensity < 0.2) return '#352363';
  if (intensity < 0.45) return '#55369E';
  if (intensity < 0.75) return '#7B4EF3';
  return '#A882FF';
}

export const TelemetryBoard: React.FC<TelemetryBoardProps> = ({
  locale,
  timeRange,
  onChangeTimeRange,
  onSyncLocalAccounts,
  syncing,
}) => {
  const api = getNexusApi();
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [heatmapMode, setHeatmapMode] = useState<HeatmapMode>('tokens');
  const [data, setData] = useState<TelemetryDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoverTip, setHoverTip] = useState<string | null>(null);

  const loadTelemetry = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getTelemetryDashboard(timeRange, providerFilter);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [api, timeRange, providerFilter]);

  useEffect(() => {
    void loadTelemetry();
  }, [loadTelemetry]);

  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center text-xs text-[var(--nx-text-secondary)]">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin text-violet-400" />
        正在加载本机多平台账号遥测数据...
      </div>
    );
  }

  // Compute max cell value for heatmap mode
  const cellVal = (c: TelemetryDashboardData['heatmap']['cells'][number]) =>
    heatmapMode === 'tokens' ? c.tokens : heatmapMode === 'requests' ? c.requests : c.cost_usd;
  const maxHeatVal = Math.max(0.0001, ...data.heatmap.cells.map(cellVal));

  const overallSuccessRate =
    data.requests_card.total > 0
      ? (((data.requests_card.total - data.requests_card.failed) / data.requests_card.total) * 100).toFixed(0)
      : '100';

  return (
    <div className="space-y-4">
      {/* Top Filter & Status Row (Exact Image 2 style) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Range Dropdown Pill */}
          <div className="relative inline-flex items-center">
            <select
              value={timeRange}
              onChange={(e) => onChangeTimeRange(e.target.value as TimeRange)}
              className="nx-card appearance-none rounded-full py-1.5 pr-8 pl-3.5 text-xs font-medium text-[var(--nx-text)] outline-none hover:border-violet-500/40"
            >
              <option value="7d">{locale === 'zh-CN' ? '本轮周限额内用量 (7天)' : 'Current Weekly Window (7d)'}</option>
              <option value="24h">{locale === 'zh-CN' ? '过去 24 小时' : 'Last 24 Hours'}</option>
              <option value="30d">{locale === 'zh-CN' ? '过去 30 天' : 'Last 30 Days'}</option>
              <option value="all">{locale === 'zh-CN' ? '全部本地历史' : 'All History'}</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[var(--nx-text-secondary)]" />
          </div>

          {/* Company / Source Dropdown Pill */}
          <div className="relative inline-flex items-center">
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="nx-card appearance-none rounded-full py-1.5 pr-8 pl-3.5 text-xs font-medium text-[var(--nx-text)] outline-none hover:border-violet-500/40"
            >
              <option value="all">{locale === 'zh-CN' ? '全部来源 (三大公司汇总)' : 'All Sources'}</option>
              <option value="openai">OpenAI (ChatGPT / Codex)</option>
              <option value="google">Google (Gemini / Antigravity)</option>
              <option value="anthropic">Anthropic (Claude / Claude Code)</option>
              {data.companies.some((c) => c.id === 'deepseek') && <option value="deepseek">DeepSeek</option>}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[var(--nx-text-secondary)]" />
          </div>

          {/* Reset & Time Range Inline Text */}
          <span className="nx-mono text-[11px] text-[var(--nx-text-secondary)]">{data.reset_banner}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={syncing || loading}
            onClick={() => void onSyncLocalAccounts().then(() => loadTelemetry())}
            className="inline-flex items-center gap-1.5 rounded-full bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-violet-600/30 transition-colors hover:bg-violet-500 disabled:opacity-50"
          >
            <Zap className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {locale === 'zh-CN' ? '同步本机账号' : 'Sync Local Accounts'}
          </button>
        </div>
      </div>

      {/* Separated 3-Company Account Strip ("把三个不同公司的分开" — Click any company to filter!) */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {data.companies.slice(0, 3).map((comp: CompanyTelemetrySummary) => {
          const theme = COMPANY_THEME[comp.id] ?? COMPANY_THEME.openai!;
          const isSelected = providerFilter === comp.id;
          return (
            <button
              key={comp.id}
              type="button"
              onClick={() => setProviderFilter((prev) => (prev === comp.id ? 'all' : comp.id))}
              className={`nx-card flex flex-col justify-between rounded-2xl p-4 text-left transition-all ${
                isSelected ? `ring-2 ring-violet-500 ${theme.ring}` : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${theme.dot}`} />
                  <span className="truncate text-xs font-semibold text-[var(--nx-text)]">{comp.name}</span>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${theme.badgeBg} ${theme.badgeText}`}>
                  {isSelected ? '当前筛选 · 点击还原' : `${comp.requests} 次请求`}
                </span>
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-2">
                <div>
                  <div className="nx-mono text-xl font-bold text-[var(--nx-text)]">
                    {formatTokensHuman(comp.total_tokens)}
                  </div>
                  <div className="mt-0.5 text-[10px] text-[var(--nx-text-secondary)]">
                    缓存命中 <span className="text-emerald-400">{comp.cache_hit_percent}%</span>
                    {comp.top_models[0] ? ` · ${comp.top_models[0]}` : ''}
                  </div>
                </div>
                <div className="text-right">
                  <div className="nx-mono text-sm font-semibold text-violet-300">
                    ${comp.estimated_cost_usd.toFixed(2)}
                  </div>
                  <div className="text-[10px] text-[var(--nx-text-muted)]">等效费用</div>
                </div>
              </div>

              {comp.quota_weekly_percent !== null ? (
                <div className="mt-3 space-y-1">
                  <div className="flex justify-between text-[10px] text-[var(--nx-text-secondary)]">
                    <span>周限额已用 {comp.quota_weekly_percent}%</span>
                    {comp.quota_5h_percent !== null && <span>5h 窗口 {comp.quota_5h_percent}%</span>}
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                    <div
                      className={`h-full rounded-full ${
                        comp.quota_weekly_percent >= 85 ? 'bg-rose-500' : 'bg-violet-500'
                      }`}
                      style={{ width: `${Math.min(100, comp.quota_weekly_percent)}%` }}
                    />
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex items-center justify-between border-t border-[var(--nx-border)] pt-2 text-[10px] text-[var(--nx-text-muted)]">
                  <span>{comp.connected ? '本机日志已连通' : '待连接'}</span>
                  <span>{comp.top_models.slice(0, 2).join(' / ') || '暂无模型记录'}</span>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* ROW 1: 3 Signature Sparkline KPI Cards (Exact Image 2!) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {/* Card 1: 请求次数 */}
        <div className="nx-card flex flex-col justify-between overflow-hidden rounded-2xl pt-5">
          <div className="px-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--nx-text-secondary)]">
                {locale === 'zh-CN' ? '请求次数' : 'Requests'}
              </span>
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/12 text-violet-300">
                <ArrowLeftRight className="h-4 w-4" />
              </div>
            </div>
            <div className="nx-mono mt-2 text-3xl font-bold tracking-tight text-[var(--nx-text)]">
              {data.requests_card.total.toLocaleString()}
            </div>
            <div className="mt-2.5 flex items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5 text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {data.requests_card.succeeded.toLocaleString()} 成功
              </span>
              <span className="inline-flex items-center gap-1.5 text-rose-400">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                {data.requests_card.failed} 错误
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--nx-text-muted)]">本机会话实测调用</div>
          </div>
          <div className="mt-4 px-3 pb-2">
            <VioletSparkline series={data.requests_card.series} />
          </div>
        </div>

        {/* Card 2: 累计 Token */}
        <div className="nx-card flex flex-col justify-between overflow-hidden rounded-2xl pt-5">
          <div className="px-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--nx-text-secondary)]">
                {locale === 'zh-CN' ? '累计 Token' : 'Total Tokens'}
              </span>
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/12 text-violet-300">
                <Layers className="h-4 w-4" />
              </div>
            </div>
            <div className="nx-mono mt-2 text-3xl font-bold tracking-tight text-[var(--nx-text)]">
              {formatTokensHuman(data.tokens_card.total)}
            </div>
            <div className="nx-mono mt-2.5 text-xs text-[var(--nx-text-secondary)]">
              {formatTokensHuman(data.tokens_card.input_display)} 输入 / {formatTokensHuman(data.tokens_card.output_display)} 输出
            </div>
            <div className="mt-0.5 text-xs text-[var(--nx-text-secondary)]">
              缓存命中 <span className="nx-mono font-semibold text-emerald-400">{data.tokens_card.cache_hit_percent}%</span>{' '}
              <span className="nx-mono text-[var(--nx-text-muted)]">({formatTokensHuman(data.tokens_card.cache_display)})</span>
            </div>
          </div>
          <div className="mt-4 px-3 pb-2">
            <VioletSparkline series={data.tokens_card.series} />
          </div>
        </div>

        {/* Card 3: 费用 */}
        <div className="nx-card flex flex-col justify-between overflow-hidden rounded-2xl pt-5">
          <div className="px-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--nx-text-secondary)]">
                {locale === 'zh-CN' ? '费用（等效 API 估算）' : 'Estimated Cost'}
              </span>
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/12 text-violet-300">
                <ReceiptText className="h-4 w-4" />
              </div>
            </div>
            <div className="nx-mono mt-2 text-3xl font-bold tracking-tight text-[var(--nx-text)]">
              ${data.cost_card.total_usd.toFixed(2)}
            </div>
            <div className="nx-mono mt-2.5 text-xs text-[var(--nx-text-secondary)]">
              单次均价 ${data.cost_card.avg_per_request_usd.toFixed(2)}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--nx-text-muted)]">
              {data.cost_card.confirmed_actual_usd > 0
                ? `另有已登记实付账单 $${data.cost_card.confirmed_actual_usd.toFixed(2)}`
                : '按模型公开单价折算，不与订阅实付混计'}
            </div>
          </div>
          <div className="mt-4 px-3 pb-2">
            <VioletSparkline series={data.cost_card.series} />
          </div>
        </div>
      </div>

      {/* ROW 2: 用量热力图 (Exact Image 2 7x36 Violet Matrix!) */}
      <div className="nx-card rounded-2xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-[var(--nx-text)]">
              {locale === 'zh-CN' ? '用量热力图' : 'Usage Heatmap'}
            </h2>
            {hoverTip && <span className="nx-mono text-[11px] text-violet-300">{hoverTip}</span>}
          </div>

          <div className="inline-flex rounded-full bg-[var(--nx-surface-elevated)] p-0.5 text-xs">
            {(
              [
                { id: 'tokens', label: 'Token' },
                { id: 'requests', label: '请求' },
                { id: 'cost', label: '费用' },
              ] as Array<{ id: HeatmapMode; label: string }>
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setHeatmapMode(m.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-all ${
                  heatmapMode === m.id
                    ? 'bg-violet-600/30 text-[var(--nx-text)] shadow-sm'
                    : 'text-[var(--nx-text-muted)] hover:text-[var(--nx-text)]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${data.heatmap.cols * 18} ${data.heatmap.rows * 18 + 22}`}
            className="w-full min-w-[600px]"
          >
            {data.heatmap.cells.map((cell) => {
              const v = cellVal(cell);
              const intensity = v > 0 ? Math.min(1, Math.pow(v / maxHeatVal, 0.55)) : 0;
              return (
                <rect
                  key={`${cell.col}-${cell.row}`}
                  x={cell.col * 18}
                  y={cell.row * 18}
                  width={13.5}
                  height={13.5}
                  rx={3.2}
                  fill={heatmapCellColor(intensity)}
                  className="cursor-pointer transition-opacity hover:opacity-80"
                  onMouseEnter={() =>
                    setHoverTip(
                      `${cell.label} · ${formatTokensHuman(cell.tokens)} Tok · ${cell.requests} 次 · $${cell.cost_usd.toFixed(3)}`,
                    )
                  }
                  onMouseLeave={() => setHoverTip(null)}
                />
              );
            })}

            {data.heatmap.x_labels.map((lbl, idx) => {
              const xPos =
                idx === 0
                  ? 0
                  : idx === data.heatmap.x_labels.length - 1
                    ? data.heatmap.cols * 18 - 4
                    : (idx / (data.heatmap.x_labels.length - 1)) * (data.heatmap.cols * 18);
              const anchor = idx === 0 ? 'start' : idx === data.heatmap.x_labels.length - 1 ? 'end' : 'middle';
              return (
                <text
                  key={`${lbl}-${idx}`}
                  x={xPos}
                  y={data.heatmap.rows * 18 + 16}
                  textAnchor={anchor}
                  fill="#716b8e"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  {lbl}
                </text>
              );
            })}
          </svg>
        </div>
      </div>

      {/* ROW 3: 模型健康时间线 (Exact Image 2!) */}
      <div className="nx-card rounded-2xl p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--nx-text)]">
            {locale === 'zh-CN' ? '模型健康时间线' : 'Model Health Timeline'}
          </h2>
          <span className="nx-mono text-xs text-[var(--nx-text-secondary)]">{overallSuccessRate}% 成功</span>
        </div>

        {data.model_health.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--nx-text-muted)]">当前时间范围无活跃模型调用</div>
        ) : (
          <div className="space-y-2.5">
            {data.model_health.map((row) => {
              const theme = COMPANY_THEME[row.provider] ?? COMPANY_THEME.openai!;
              return (
                <div key={row.model} className="flex items-center gap-3">
                  <div className="flex w-44 shrink-0 items-center gap-2 truncate">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${theme.dot}`} />
                    <span className="nx-mono truncate text-xs text-[var(--nx-text)]" title={row.model}>
                      {row.model}
                    </span>
                  </div>

                  <div className="grid flex-1 grid-cols-32 gap-1" style={{ gridTemplateColumns: 'repeat(32, minmax(0, 1fr))' }}>
                    {row.slots.map((st, idx) => (
                      <div
                        key={idx}
                        className={`h-4 rounded-[4px] ${
                          st === 'ok'
                            ? 'bg-[#52B765]'
                            : st === 'error'
                              ? 'bg-[#E05252]'
                              : 'bg-white/[0.045]'
                        }`}
                      />
                    ))}
                  </div>

                  <div className="nx-mono w-12 shrink-0 text-right text-xs text-[var(--nx-text-secondary)]">
                    {row.success_rate}%
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ROW 4: Token 分布 & 费用分布 Donut Chart Cards (Exact Image 2!) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="nx-card rounded-2xl p-5">
          <h2 className="mb-5 text-sm font-semibold text-[var(--nx-text)]">
            {locale === 'zh-CN' ? 'Token 分布' : 'Token Distribution'}
          </h2>
          <MultiSegmentDonut
            centerTitle={formatTokensHuman(data.tokens_card.total)}
            centerSub="Token"
            segments={data.distributions.map((d, i) => ({
              label: d.model,
              valueText: formatTokensHuman(d.tokens),
              percent: d.token_percent,
              color: DONUT_COLORS[i % DONUT_COLORS.length]!,
            }))}
          />
        </div>

        <div className="nx-card rounded-2xl p-5">
          <h2 className="mb-5 text-sm font-semibold text-[var(--nx-text)]">
            {locale === 'zh-CN' ? '费用分布' : 'Cost Distribution'}
          </h2>
          <MultiSegmentDonut
            centerTitle={`$${data.cost_card.total_usd.toFixed(2)}`}
            centerSub="费用 (USD)"
            segments={data.distributions.map((d, i) => ({
              label: d.model,
              valueText: `$${d.cost_usd.toFixed(2)}`,
              percent: d.cost_percent,
              color: DONUT_COLORS[i % DONUT_COLORS.length]!,
            }))}
          />
        </div>
      </div>
    </div>
  );
};
