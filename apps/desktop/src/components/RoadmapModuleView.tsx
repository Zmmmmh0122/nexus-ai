import React from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Cpu,
  FolderKanban,
  Lock,
  Sparkles,
  Workflow,
} from 'lucide-react';
import type { Locale, ModuleId } from '@nexus-ai/contracts';
import { MODULE_META } from '../lib/i18n';

interface RoadmapModuleViewProps {
  moduleId: Exclude<ModuleId, 'overview' | 'usage' | 'agents' | 'models' | 'prompts' | 'settings'>;
  locale: Locale;
}

const BLUEPRINTS: Record<
  Exclude<ModuleId, 'overview' | 'usage' | 'agents' | 'models' | 'prompts' | 'settings'>,
  {
    icon: React.ComponentType<{ className?: string }>;
    gradient: string;
    taglineZh: string;
    taglineEn: string;
    capabilities: Array<{ titleZh: string; titleEn: string; descZh: string; descEn: string }>;
    guaranteesZh: string[];
    guaranteesEn: string[];
  }
> = {
  workspaces: {
    icon: FolderKanban,
    gradient: 'from-sky-500/20 via-blue-500/10 to-transparent',
    taglineZh: '独立项目工作空间、核心文档索引与多 Agent 受控上下文清单共享',
    taglineEn: 'Isolated project workspaces, living docs indexing, and scoped multi-agent context manifests.',
    capabilities: [
      {
        titleZh: '核心文档治理',
        titleEn: 'Living Project Docs',
        descZh: '索引 PROJECT.md、ARCHITECTURE.md、TASKS.md、CHANGELOG.md、DECISIONS.md',
        descEn: 'Indexes PROJECT, ARCHITECTURE, TASKS, CHANGELOG, and DECISIONS without overwriting.',
      },
      {
        titleZh: '受控上下文清单',
        titleEn: 'Scoped Context Manifests',
        descZh: '按版本授权指定文档片段给特定 Agent，告别每次切换 AI 重复介绍项目',
        descEn: 'Grant versioned file slices to specific agents without re-explaining your project.',
      },
      {
        titleZh: '产物归属与差异审批',
        titleEn: 'Artifact Ownership & Diff Gate',
        descZh: 'Agent 产物先以独立版本呈现，落盘前核对基准摘要并由用户确认',
        descEn: 'Reviews diffs against base checksums before writing to user directories.',
      },
      {
        titleZh: '跨项目严格隔离',
        titleEn: 'Cross-workspace Isolation',
        descZh: '路径规范化与符号链接校验，阻止越界读写',
        descEn: 'Canonical path and symlink validation prevents cross-project leakage.',
      },
    ],
    guaranteesZh: ['首次打开项目绝不擅自覆盖已有文件', '移除工作空间默认仅解除关联，不删除源码'],
    guaranteesEn: ['Never overwrites existing project files on open', 'Removing a workspace never deletes your source files'],
  },
  automations: {
    icon: Workflow,
    gradient: 'from-amber-500/20 via-orange-500/10 to-transparent',
    taglineZh: '定时报告、额度预警、任务完成通知与带审批边界的自动化工作流',
    taglineEn: 'Scheduled reports, quota alerts, task completion notifications, and permissioned automations.',
    capabilities: [
      {
        titleZh: '每日 AI 使用报告',
        titleEn: 'Daily AI Usage Report',
        descZh: '按本地时区生成日报，明确标注数据覆盖率、费用口径与缺失项',
        descEn: 'Timezone-aware daily digests with coverage and cost provenance.',
      },
      {
        titleZh: '智能额度预警',
        titleEn: 'Quota Threshold Alerts',
        descZh: '按账号、额度池、窗口与阈值去重提醒，区分低额度与数据过期',
        descEn: 'Deduplicated alerts per account, pool, window, and freshness.',
      },
      {
        titleZh: 'Agent 终态通知与结果整理',
        titleEn: 'Run Notifications & Summaries',
        descZh: '任务完成或失败即时推送本地通知，隐藏敏感正文',
        descEn: 'Local notifications on run completion or failure with redacted previews.',
      },
      {
        titleZh: '休眠恢复与防循环',
        titleEn: 'Sleep Recovery & Loop Guards',
        descZh: '支持错过执行策略、触发深度上限与冷却时间，高风险动作等待审批',
        descEn: 'Configurable missed-run policy, depth caps, and approval gates.',
      },
    ],
    guaranteesZh: ['所有自动化规则具备执行日志与失败重试隔离', '不继承桌面交互权限，禁止静默修改文件或切号'],
    guaranteesEn: ['Full execution audit trail and isolated retries', 'Never auto-approves destructive or paid actions'],
  },
};

export const RoadmapModuleView: React.FC<RoadmapModuleViewProps> = ({ moduleId, locale }) => {
  const meta = MODULE_META[moduleId];
  const bp = BLUEPRINTS[moduleId];
  const Icon = bp.icon;

  return (
    <div className="mx-auto max-w-[1160px] space-y-6 pb-10">
      {/* Hero Banner */}
      <div className={`nx-card relative overflow-hidden rounded-3xl bg-gradient-to-br p-7 ${bp.gradient}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface)]/80 px-3 py-1 text-[11px] font-medium text-[var(--nx-text-secondary)]">
              <Lock className="h-3 w-3 text-indigo-400" />
              <span>
                {locale === 'zh-CN'
                  ? `状态：尚未实现 · 计划交付阶段 ${meta.targetVersion}`
                  : `Status: Not Implemented · Scheduled for ${meta.targetVersion}`}
              </span>
            </div>
            <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight text-[var(--nx-text)]">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--nx-surface)] border border-[var(--nx-border-strong)] text-indigo-400 shadow-sm">
                <Icon className="h-5 w-5" />
              </span>
              {locale === 'zh-CN' ? meta.zh : meta.en}
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-[var(--nx-text-secondary)]">
              {locale === 'zh-CN' ? bp.taglineZh : bp.taglineEn}
            </p>
          </div>
          <span className="nx-mono rounded-xl border border-indigo-500/30 bg-indigo-500/12 px-3 py-1.5 text-xs font-semibold text-indigo-400">
            {meta.targetVersion}
          </span>
        </div>
      </div>

      {/* Planned Capabilities Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {bp.capabilities.map((cap) => (
          <div key={cap.titleEn} className="nx-card rounded-2xl p-5">
            <div className="text-sm font-semibold text-[var(--nx-text)]">
              {locale === 'zh-CN' ? cap.titleZh : cap.titleEn}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--nx-text-secondary)]">
              {locale === 'zh-CN' ? cap.descZh : cap.descEn}
            </p>
          </div>
        ))}
      </div>

      {/* Architectural Guarantees */}
      <div className="nx-card rounded-2xl p-5">
        <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--nx-text-muted)]">
          {locale === 'zh-CN' ? '架构与安全约束（已锁定）' : 'Locked Architectural Guarantees'}
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {(locale === 'zh-CN' ? bp.guaranteesZh : bp.guaranteesEn).map((g) => (
            <div key={g} className="nx-surface-elevated flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs text-[var(--nx-text)]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>{g}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
