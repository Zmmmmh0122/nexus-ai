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
  moduleId: Exclude<ModuleId, 'overview' | 'settings'>;
  locale: Locale;
}

const BLUEPRINTS: Record<
  Exclude<ModuleId, 'overview' | 'settings'>,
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
  usage: {
    icon: Activity,
    gradient: 'from-indigo-500/20 via-cyan-500/10 to-transparent',
    taglineZh: '统一 Token 分析、API 与订阅分离成本核算、5 小时与每周额度监控中心',
    taglineEn: 'Unified token analytics, separated API & subscription cost tracking, and quota monitoring.',
    capabilities: [
      {
        titleZh: 'Provider Adapter 采集框架',
        titleEn: 'Provider Adapter Framework',
        descZh: 'OpenAI、Anthropic、Google、DeepSeek、OpenRouter、Cursor 独立解耦接入',
        descEn: 'Modular adapters for OpenAI, Anthropic, Google, DeepSeek, OpenRouter, and Cursor.',
      },
      {
        titleZh: '多维度 Token 核算',
        titleEn: 'Multi-dimensional Token Accounting',
        descZh: '严格区分 Input、Output、Cache 与来源提供的 Reasoning Tokens，避免重叠误算',
        descEn: 'Separates input, output, cache, and provider-reported reasoning tokens.',
      },
      {
        titleZh: '真实费用与估算分离',
        titleEn: 'Actual vs Estimated Cost',
        descZh: '订阅实付、API 账单与等效估算价分栏展示，杜绝重复计费',
        descEn: 'Keeps subscription payments, API invoices, and estimates strictly separated.',
      },
      {
        titleZh: '多账号额度与耗尽预测',
        titleEn: 'Multi-account Quota Monitor',
        descZh: '5 小时与每周窗口独立跟踪，未知额度永不伪造余额或清零倒计时',
        descEn: 'Tracks 5-hour and weekly windows independently; never fabricates unknown balances.',
      },
    ],
    guaranteesZh: ['所有指标标明来源与可信度（实测/观测/手动/估算/未知）', '支持按平台、模型、项目与自定义时区筛选'],
    guaranteesEn: ['Every metric carries explicit provenance and confidence', 'Timezone-accurate daily, weekly, and monthly rollups'],
  },
  agents: {
    icon: Bot,
    gradient: 'from-emerald-500/20 via-teal-500/10 to-transparent',
    taglineZh: '统一管理 Claude Code、OpenAI Codex、Gemini CLI 与多 Agent 协同任务图',
    taglineEn: 'Unified registry, runtime manager, and task DAG for Claude Code, Codex, and Gemini CLI.',
    capabilities: [
      {
        titleZh: 'Agent Registry 能力探测',
        titleEn: 'Agent Registry & Capability Probe',
        descZh: '独立检测已安装、已登录、可执行与可控能力，按实测能力启用操作',
        descEn: 'Verifies installation, auth, and lifecycle controls per CLI/ACP/MCP driver.',
      },
      {
        titleZh: 'DAG 任务编排与并行执行',
        titleEn: 'Task DAG & Parallel Execution',
        descZh: '需求分析 → 架构设计 → 开发 → 测试 → 代码审查，显式任务协议交接产物',
        descEn: 'Explicit handoff protocol and versioned artifacts between collaborating agents.',
      },
      {
        titleZh: '实时监控与审批边界',
        titleEn: 'Execution Monitor & Approvals',
        descZh: '实时日志流、工具调用记录、文件写入与命令执行前强制人工审批',
        descEn: 'Live logs, tool-call audit trail, and approval gates before mutating actions.',
      },
      {
        titleZh: '崩溃核查与幂等恢复',
        titleEn: 'Crash Reconciliation',
        descZh: '服务重启后先核实受管进程与产物状态，杜绝重复扣费或覆盖文件',
        descEn: 'Reconciles in-flight runs safely on restart without duplicate side effects.',
      },
    ],
    guaranteesZh: ['优先使用官方 CLI、ACP 与 MCP 公开协议', '禁止不同 Agent 隐式共享全部会话上下文'],
    guaranteesEn: ['Official CLI, ACP, and MCP integrations only', 'Explicit scoped context handoff between agents'],
  },
  models: {
    icon: Cpu,
    gradient: 'from-violet-500/20 via-indigo-500/10 to-transparent',
    taglineZh: '跨平台模型目录、API Key DPAPI 加密管理、价格版本与模型对比',
    taglineEn: 'Cross-provider model catalog, DPAPI-encrypted keys, pricing versions, and comparisons.',
    capabilities: [
      {
        titleZh: '模型目录与能力矩阵',
        titleEn: 'Model Catalog & Capabilities',
        descZh: '按供应商、端点、上下文窗口与多模态能力检索与分类',
        descEn: 'Search and filter models by provider, endpoint, context window, and capabilities.',
      },
      {
        titleZh: 'API Key 安全保管',
        titleEn: 'DPAPI Key Vault',
        descZh: '通过 Windows DPAPI CurrentUser 加密存储，业务库仅保留引用',
        descEn: 'Encrypted via Windows DPAPI; never stored in plaintext in SQLite.',
      },
      {
        titleZh: '价格版本与成本对比',
        titleEn: 'Pricing History & Comparison',
        descZh: '按生效时间记录各模型单价，为用量估算提供可追溯依据',
        descEn: 'Versioned pricing tables for transparent cost estimation and model comparison.',
      },
      {
        titleZh: '任务级模型建议',
        titleEn: 'Advisory Model Recommendations',
        descZh: '仅提供透明建议，绝不未经授权自动切换账号或消耗额度',
        descEn: 'Advisory-only recommendations; never switches accounts silently.',
      },
    ],
    guaranteesZh: ['支持 OpenAI、Anthropic、Google、DeepSeek 及兼容端点', '只读连接探测优先，计费探测前显式告知'],
    guaranteesEn: ['Supports OpenAI, Anthropic, Google, DeepSeek, and OpenAI-compatible APIs', 'Read-only probes first'],
  },
  prompts: {
    icon: Sparkles,
    gradient: 'from-fuchsia-500/20 via-violet-500/10 to-transparent',
    taglineZh: '桌面端与浏览器扩展共享的版本化提示词库与场景模板中心',
    taglineEn: 'Versioned prompt library and scenario templates shared across Desktop and Browser Extension.',
    capabilities: [
      {
        titleZh: '场景模板与变量渲染',
        titleEn: 'Scenario Templates & Variables',
        descZh: '内置编程、研究、学习、分析、写作模板，安全替换声明变量',
        descEn: 'Built-in templates for coding, research, study, analysis, and writing.',
      },
      {
        titleZh: '只追加修订历史',
        titleEn: 'Append-only Revisions',
        descZh: '完整保留每次修改差异，历史任务始终指向原版本',
        descEn: 'Full revision diff history with immutable task references.',
      },
      {
        titleZh: '扩展快捷插入',
        titleEn: 'Browser Extension Quick Insert',
        descZh: '在 ChatGPT / Claude / Gemini 网页内一键预览并插入，不自动提交',
        descEn: 'Preview and insert into web chat inputs with explicit user confirmation.',
      },
      {
        titleZh: '模型适配与优化',
        titleEn: 'Model Adaptation',
        descZh: '本地规则优先优化，调用外部模型优化前单独确认内容与费用',
        descEn: 'Local rule optimization first; explicit opt-in before external LLM calls.',
      },
    ],
    guaranteesZh: ['浏览器扩展仅读取用户明确共享的模板版本', '绝不保存用户填入的敏感临时变量'],
    guaranteesEn: ['Extension only reads explicitly shared revisions', 'Sensitive template variables are never persisted'],
  },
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
