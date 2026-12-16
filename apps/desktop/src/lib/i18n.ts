import type { ImplementationStatus, Locale, Measurement, ModuleId } from '@nexus-ai/contracts';

export const MODULE_META: Record<
  ModuleId,
  {
    zh: string;
    en: string;
    shortZh: string;
    shortEn: string;
    group: 'command' | 'assets' | 'system';
    targetVersion: string;
  }
> = {
  overview: {
    zh: '智枢总览',
    en: 'Overview',
    shortZh: '全局状态与实时事件',
    shortEn: 'Command & live telemetry',
    group: 'command',
    targetVersion: 'V0.1',
  },
  usage: {
    zh: '用量分析',
    en: 'Usage',
    shortZh: 'Token、费用与额度',
    shortEn: 'Tokens, cost & quotas',
    group: 'command',
    targetVersion: 'V0.2',
  },
  agents: {
    zh: '智能体中心',
    en: 'Agents',
    shortZh: '多 Agent 调度与监控',
    shortEn: 'Agent runtime & tasks',
    group: 'command',
    targetVersion: 'V0.3',
  },
  models: {
    zh: '模型中心',
    en: 'Models',
    shortZh: '目录、价格与对比',
    shortEn: 'Catalog & pricing',
    group: 'assets',
    targetVersion: 'V0.4',
  },
  prompts: {
    zh: '提示词库',
    en: 'Prompts',
    shortZh: '模板、版本与扩展共享',
    shortEn: 'Templates & revisions',
    group: 'assets',
    targetVersion: 'V0.4',
  },
  workspaces: {
    zh: '工作空间',
    en: 'Workspaces',
    shortZh: '项目资料与上下文共享',
    shortEn: 'Project context sharing',
    group: 'assets',
    targetVersion: 'V0.5',
  },
  automations: {
    zh: '自动化中心',
    en: 'Automations',
    shortZh: '定时报告与预警规则',
    shortEn: 'Schedules & triggers',
    group: 'assets',
    targetVersion: 'V0.5',
  },
  settings: {
    zh: '系统设置',
    en: 'Settings',
    shortZh: '配对、备份、恢复与清理',
    shortEn: 'Pairing, backup & restore',
    group: 'system',
    targetVersion: 'V1.0',
  },
};

export function labelStatus(status: ImplementationStatus, locale: Locale): string {
  const map: Record<ImplementationStatus, { zh: string; en: string }> = {
    implemented: { zh: '已实现', en: 'Implemented' },
    partial: { zh: '部分实现', en: 'Partial' },
    not_implemented: { zh: '待开发', en: 'Planned' },
    awaiting_provider: { zh: '等待平台接口', en: 'Awaiting Provider' },
  };
  return locale === 'zh-CN' ? map[status].zh : map[status].en;
}

export function labelMeasurement(m: Measurement, locale: Locale): string {
  const map: Record<Measurement, { zh: string; en: string }> = {
    reported: { zh: '实测', en: 'Reported' },
    observed: { zh: '观测', en: 'Observed' },
    manual: { zh: '手动', en: 'Manual' },
    estimated: { zh: '估算', en: 'Estimated' },
    unknown: { zh: '未知', en: 'Unknown' },
  };
  return locale === 'zh-CN' ? map[m].zh : map[m].en;
}
