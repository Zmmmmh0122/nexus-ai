import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  Clock,
  Copy,
  FileBarChart2,
  History,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Workflow,
} from 'lucide-react';
import type {
  AgentRecord,
  AutomationActionKind,
  AutomationRuleRecord,
  AutomationRunRecord,
  AutomationTriggerKind,
  CatchUpPolicy,
  Locale,
  NotificationRecord,
} from '@nexus-ai/contracts';
import { getNexusApi } from '../lib/api';

interface AutomationsViewProps {
  locale: Locale;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onNotificationsChanged?: () => void;
}

type AutoTab = 'rules' | 'notifications' | 'runs';

export const AutomationsView: React.FC<AutomationsViewProps> = ({
  locale,
  onToast,
  onNotificationsChanged,
}) => {
  const api = getNexusApi();
  const zh = locale === 'zh-CN';

  const [activeTab, setActiveTab] = useState<AutoTab>('rules');
  const [rules, setRules] = useState<AutomationRuleRecord[]>([]);
  const [runs, setRuns] = useState<AutomationRunRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedNotifId, setSelectedNotifId] = useState<string | null>(null);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [loading, setLoading] = useState(false);

  // Create rule modal/drawer state
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerKind, setTriggerKind] = useState<AutomationTriggerKind>('schedule_daily');
  const [dailyTime, setDailyTime] = useState('21:00');
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [thresholdPercent, setThresholdPercent] = useState(80);
  const [actionKind, setActionKind] = useState<AutomationActionKind>('generate_usage_report');
  const [reportRange, setReportRange] = useState<'24h' | '7d' | '30d'>('24h');
  const [dispatchAgentId, setDispatchAgentId] = useState('');
  const [dispatchGoal, setDispatchGoal] = useState('');
  const [catchUpPolicy, setCatchUpPolicy] = useState<CatchUpPolicy>('run_once');
  const [cooldownMinutes, setCooldownMinutes] = useState(60);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rRes, runRes, nRes, agRes] = await Promise.all([
        api.listAutomationRules(),
        api.listAutomationRuns(),
        api.listNotifications(false),
        api.listAgents(),
      ]);
      setRules(rRes.items);
      setRuns(runRes.items);
      setNotifications(nRes.items);
      setUnreadCount(nRes.unread_count);
      setAgents(agRes.items);
      if (agRes.items.length > 0 && !dispatchAgentId) {
        setDispatchAgentId(agRes.items[0]!.id);
      }
      if (nRes.items.length > 0) {
        setSelectedNotifId((prev) =>
          prev && nRes.items.some((x) => x.id === prev) ? prev : nRes.items[0]!.id,
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load automations', 'error');
    } finally {
      setLoading(false);
    }
  }, [api, dispatchAgentId, onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedNotification =
    notifications.find((n) => n.id === selectedNotifId) ?? notifications[0] ?? null;

  const handleToggleRule = async (rule: AutomationRuleRecord) => {
    try {
      await api.updateAutomationRule(rule.id, { enabled: !rule.enabled });
      await loadAll();
      onToast(
        !rule.enabled
          ? zh
            ? `已启用规则「${rule.name}」`
            : `Enabled ${rule.name}`
          : zh
            ? `已暂停规则「${rule.name}」`
            : `Paused ${rule.name}`,
        'info',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleRunNow = async (rule: AutomationRuleRecord) => {
    setLoading(true);
    try {
      const res = await api.runAutomationRule(rule.id);
      await loadAll();
      onNotificationsChanged?.();
      if (res.notification) {
        setSelectedNotifId(res.notification.id);
        setActiveTab('notifications');
      }
      onToast(
        zh ? `已执行「${rule.name}」：${res.run.summary.slice(0, 68)}` : `Executed ${rule.name}`,
        res.run.status === 'failed' ? 'error' : 'success',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Manual execution failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleEvaluateDue = async () => {
    setLoading(true);
    try {
      const res = await api.evaluateAutomations();
      await loadAll();
      onNotificationsChanged?.();
      onToast(
        res.runs.length > 0
          ? `到期巡检完成：触发了 ${res.runs.length} 条计划任务`
          : zh
            ? '到期巡检完成：当前无逾期未执行的定时任务'
            : 'Schedule check complete: no overdue rules',
        'info',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Evaluation failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onToast(zh ? '请输入规则名称' : 'Rule name is required', 'error');
      return;
    }
    const triggerConfig: Record<string, unknown> =
      triggerKind === 'schedule_daily'
        ? { daily_time: dailyTime }
        : triggerKind === 'schedule_interval'
          ? { interval_minutes: intervalMinutes }
          : triggerKind === 'quota_threshold'
            ? { threshold_percent: thresholdPercent, provider: 'all' }
            : {};

    const actionConfig: Record<string, unknown> =
      actionKind === 'generate_usage_report'
        ? { range: reportRange }
        : actionKind === 'dispatch_agent_task'
          ? { agent_id: dispatchAgentId, goal: dispatchGoal }
          : {};

    try {
      await api.createAutomationRule({
        name: name.trim(),
        description: description.trim() || null,
        enabled: true,
        trigger_kind: triggerKind,
        trigger_config: triggerConfig,
        action_kind: actionKind,
        action_config: actionConfig,
        require_approval: actionKind === 'dispatch_agent_task',
        catch_up_policy: catchUpPolicy,
        cooldown_minutes: cooldownMinutes,
      });
      setShowCreate(false);
      setName('');
      setDescription('');
      await loadAll();
      onToast(zh ? '自动化规则已创建并写入本地调度引擎' : 'Automation rule created', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create rule', 'error');
    }
  };

  const handleDeleteRule = async (rule: AutomationRuleRecord) => {
    try {
      await api.deleteAutomationRule(rule.id);
      await loadAll();
      onToast(zh ? `已删除规则「${rule.name}」` : `Deleted ${rule.name}`, 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const handleMarkRead = async (notif: NotificationRecord) => {
    setSelectedNotifId(notif.id);
    if (!notif.is_read) {
      await api.markNotificationRead(notif.id);
      await loadAll();
      onNotificationsChanged?.();
    }
  };

  const handleMarkAllRead = async () => {
    await api.markAllNotificationsRead();
    await loadAll();
    onNotificationsChanged?.();
    onToast(zh ? '全部通知已标记为已读' : 'All notifications marked as read', 'success');
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--nx-text)]">
              {zh ? '自动化与通知中心 (Nexus Automations)' : 'Automations & Reports'}
            </h1>
            <span className="rounded-full border border-violet-500/30 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-300">
              V0.5 Local Scheduler
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--nx-text-muted)]">
            {zh
              ? '本地每日 AI 使用报告、订阅额度阈值去重预警、Agent 终态归档与休眠唤醒防风暴恢复（涉外部命令强制人工审批）'
              : 'Scheduled AI usage reports, deduplicated quota alerts, sleep catch-up guard, and approval-gated actions'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleEvaluateDue()}
            disabled={loading}
            className="nx-surface-elevated flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-[var(--nx-text)] hover:border-[var(--nx-border-strong)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-violet-400 ${loading ? 'animate-spin' : ''}`} />
            <span>{zh ? '巡检到期计划' : 'Check Schedules'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-lg shadow-violet-600/25 hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{zh ? '新建自动化规则' : 'New Rule'}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-4">
        <div className="nx-card rounded-2xl p-4">
          <div className="text-[11px] text-[var(--nx-text-muted)]">{zh ? '运行中规则' : 'Enabled Rules'}</div>
          <div className="nx-mono mt-1 text-2xl font-bold text-[var(--nx-text)]">
            {rules.filter((r) => r.enabled).length} <span className="text-xs font-normal text-[var(--nx-text-muted)]">/ {rules.length}</span>
          </div>
        </div>
        <div className="nx-card rounded-2xl p-4">
          <div className="text-[11px] text-[var(--nx-text-muted)]">{zh ? '未读通知与日报' : 'Unread Reports & Alerts'}</div>
          <div className="nx-mono mt-1 text-2xl font-bold text-violet-300">{unreadCount}</div>
        </div>
        <div className="nx-card rounded-2xl p-4">
          <div className="text-[11px] text-[var(--nx-text-muted)]">{zh ? '累计执行 / 幂等拦截' : 'Runs / Dedup Skips'}</div>
          <div className="nx-mono mt-1 text-2xl font-bold text-emerald-400">
            {runs.filter((r) => r.status === 'succeeded').length}{' '}
            <span className="text-xs font-normal text-[var(--nx-text-muted)]">
              ({zh ? '去重跳过' : 'dedup'} {runs.filter((r) => r.status === 'skipped_dedup').length})
            </span>
          </div>
        </div>
        <div className="nx-card rounded-2xl p-4">
          <div className="text-[11px] text-[var(--nx-text-muted)]">{zh ? '防循环与审批边界' : 'Safety Guards'}</div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-emerald-400">
            <ShieldAlert className="h-4 w-4" />
            <span>{zh ? 'Loop Guard · 休眠防风暴已开启' : 'Loop & Catch-up Guard Active'}</span>
          </div>
        </div>
      </div>

      {/* Create Rule Form */}
      {showCreate && (
        <form onSubmit={handleCreateRule} className="nx-card rounded-2xl p-5 space-y-4">
          <div className="text-sm font-semibold text-[var(--nx-text)]">
            {zh ? '创建本地自动化规则' : 'Create Local Automation Rule'}
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] text-[var(--nx-text-secondary)]">{zh ? '规则名称' : 'Rule Name'}</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={zh ? '例如：每周 AI 成本复盘报告' : 'Weekly Cost Digest'}
                className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)] outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--nx-text-secondary)]">{zh ? '触发条件' : 'Trigger'}</label>
              <select
                value={triggerKind}
                onChange={(e) => setTriggerKind(e.target.value as AutomationTriggerKind)}
                className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)] outline-none"
              >
                <option value="schedule_daily">{zh ? '每日定时触发 (Daily)' : 'Daily Schedule'}</option>
                <option value="schedule_interval">{zh ? '固定间隔巡检 (Interval)' : 'Interval Schedule'}</option>
                <option value="quota_threshold">{zh ? '订阅额度超过阈值 (%)' : 'Quota Threshold %'}</option>
                <option value="agent_run_completed">{zh ? 'Agent 任务执行成功时' : 'On Agent Run Completed'}</option>
                <option value="agent_run_failed">{zh ? 'Agent 任务执行失败时' : 'On Agent Run Failed'}</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--nx-text-secondary)]">{zh ? '执行动作' : 'Action'}</label>
              <select
                value={actionKind}
                onChange={(e) => setActionKind(e.target.value as AutomationActionKind)}
                className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)] outline-none"
              >
                <option value="generate_usage_report">{zh ? '生成统一 AI 使用与费用日报' : 'Generate AI Usage Report'}</option>
                <option value="create_quota_alert">{zh ? '发送去重额度高水位预警' : 'Send Deduplicated Quota Alert'}</option>
                <option value="snapshot_workspace_progress">{zh ? '刷新所有工作空间进度快照' : 'Snapshot Workspace Progress'}</option>
                <option value="summarize_run_result">{zh ? '归档 Agent 任务结果摘要' : 'Archive Agent Run Summary'}</option>
                <option value="dispatch_agent_task">{zh ? '派发 Agent 任务（强制人工审批）' : 'Dispatch Agent Task (Approval Required)'}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-4">
            {triggerKind === 'schedule_daily' && (
              <div>
                <label className="mb-1 block text-[11px] text-[var(--nx-text-secondary)]">{zh ? '每日触发时刻' : 'Daily Time'}</label>
                <input
                  type="time"
                  value={dailyTime}
                  onChange={(e) => setDailyTime(e.target.value)}
                  className="nx-surface-elevated nx-mono w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)]"
                />
              </div>
            )}
            {triggerKind === 'schedule_interval' && (
              <div>
                <label className="mb-1 block text-[11px] text-[var(--nx-text-secondary)]">{zh ? '间隔分钟数' : 'Interval (min)'}</label>
                <input
                  type="number"
                  min={1}
                  value={intervalMinutes}
                  onChange={(e) => setIntervalMinutes(Number(e.target.value) || 60)}
                  className="nx-surface-elevated nx-mono w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)]"
                />
              </div>
            )}
            {triggerKind === 'quota_threshold' && (
              <div>
                <label className="mb-1 block text-[11px] text-[var(--nx-text-secondary)]">{zh ? '预警阈值 (%)' : 'Threshold (%)'}</label>
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={thresholdPercent}
                  onChange={(e) => setThresholdPercent(Number(e.target.value) || 80)}
                  className="nx-surface-elevated nx-mono w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)]"
                />
              </div>
            )}
            {actionKind === 'generate_usage_report' && (
              <div>
                <label className="mb-1 block text-[11px] text-[var(--nx-text-secondary)]">{zh ? '报告统计范围' : 'Report Window'}</label>
                <select
                  value={reportRange}
                  onChange={(e) => setReportRange(e.target.value as '24h' | '7d' | '30d')}
                  className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)]"
                >
                  <option value="24h">24h</option>
                  <option value="7d">7d</option>
                  <option value="30d">30d</option>
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-[11px] text-[var(--nx-text-secondary)]">{zh ? '休眠唤醒恢复策略' : 'Sleep Catch-up Policy'}</label>
              <select
                value={catchUpPolicy}
                onChange={(e) => setCatchUpPolicy(e.target.value as CatchUpPolicy)}
                className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)]"
              >
                <option value="run_once">{zh ? '合并补跑一次 (run_once)' : 'Consolidate & Run Once'}</option>
                <option value="skip">{zh ? '跳过逾期计划 (skip)' : 'Skip Missed Window'}</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--nx-text-secondary)]">{zh ? '去重冷却窗口 (分钟)' : 'Cooldown (min)'}</label>
              <input
                type="number"
                min={0}
                value={cooldownMinutes}
                onChange={(e) => setCooldownMinutes(Number(e.target.value) || 0)}
                className="nx-surface-elevated nx-mono w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)]"
              />
            </div>
          </div>

          {actionKind === 'dispatch_agent_task' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12 rounded-xl border border-amber-500/30 bg-amber-500/8 p-3">
              <div className="md:col-span-4">
                <select
                  value={dispatchAgentId}
                  onChange={(e) => setDispatchAgentId(e.target.value)}
                  className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)]"
                >
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-8">
                <input
                  type="text"
                  value={dispatchGoal}
                  onChange={(e) => setDispatchGoal(e.target.value)}
                  placeholder={zh ? '任务目标（触发后自动进入人工待审批队列，绝不静默执行）' : 'Task goal (requires manual approval)'}
                  className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)]"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="nx-surface-elevated rounded-xl px-3.5 py-1.5 text-xs text-[var(--nx-text-secondary)]"
            >
              {zh ? '取消' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="rounded-xl bg-violet-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-violet-500"
            >
              {zh ? '保存规则' : 'Save Rule'}
            </button>
          </div>
        </form>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center justify-between border-b border-[var(--nx-border)] pb-3">
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'rules', zh: `规则引擎 (${rules.length})`, en: `Rules (${rules.length})`, icon: Workflow },
              {
                id: 'notifications',
                zh: `通知与使用日报 (${notifications.length})`,
                en: `Reports & Alerts (${notifications.length})`,
                icon: Bell,
              },
              { id: 'runs', zh: `执行与去重日志 (${runs.length})`, en: `Audit Runs (${runs.length})`, icon: History },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                  active
                    ? 'bg-violet-500/18 text-violet-300 shadow-[inset_0_0_0_1px_rgba(139,92,246,0.35)]'
                    : 'text-[var(--nx-text-secondary)] hover:bg-[var(--nx-surface-elevated)] hover:text-[var(--nx-text)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{zh ? t.zh : t.en}</span>
                {t.id === 'notifications' && unreadCount > 0 && (
                  <span className="nx-mono ml-1 rounded-full bg-violet-500 px-1.5 py-0.2 text-[10px] text-white">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {activeTab === 'notifications' && unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void handleMarkAllRead()}
            className="nx-surface-elevated flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs text-violet-300"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>{zh ? '全部标为已读' : 'Mark All Read'}</span>
          </button>
        )}
      </div>

      {/* TAB 1: Rules Engine */}
      {activeTab === 'rules' && (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {rules.map((rule) => (
            <div key={rule.id} className="nx-card flex flex-col justify-between rounded-2xl p-5 space-y-4">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--nx-text)]">{rule.name}</span>
                      {rule.require_approval && (
                        <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                          {zh ? '需人工审批' : 'Approval Gate'}
                        </span>
                      )}
                    </div>
                    {rule.description && (
                      <p className="mt-1 text-xs text-[var(--nx-text-muted)] leading-relaxed">{rule.description}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleToggleRule(rule)}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
                      rule.enabled
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'bg-[var(--nx-surface-elevated)] text-[var(--nx-text-muted)]'
                    }`}
                  >
                    {rule.enabled ? (zh ? '已启用' : 'Enabled') : zh ? '已停用' : 'Paused'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1 text-[10px]">
                  <span className="nx-mono rounded-md bg-violet-500/12 px-2 py-0.5 text-violet-300">
                    trigger: {rule.trigger_kind}
                  </span>
                  <span className="nx-mono rounded-md bg-indigo-500/12 px-2 py-0.5 text-indigo-300">
                    action: {rule.action_kind}
                  </span>
                  <span className="nx-mono rounded-md bg-[var(--nx-surface-elevated)] px-2 py-0.5 text-[var(--nx-text-secondary)]">
                    catch_up: {rule.catch_up_policy}
                  </span>
                  <span className="nx-mono rounded-md bg-[var(--nx-surface-elevated)] px-2 py-0.5 text-[var(--nx-text-secondary)]">
                    cooldown: {rule.cooldown_minutes}m
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nx-border)] pt-3">
                <div className="nx-mono text-[10px] text-[var(--nx-text-muted)] space-y-0.5">
                  <div className="flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    <span>
                      {zh ? '下次计划：' : 'Next:'}{' '}
                      {rule.next_run_at ? new Date(rule.next_run_at).toLocaleString() : zh ? '事件实时驱动' : 'Event-driven'}
                    </span>
                  </div>
                  <div>
                    {zh ? '最近状态：' : 'Last:'}{' '}
                    <span
                      className={
                        rule.last_status === 'succeeded'
                          ? 'text-emerald-400'
                          : rule.last_status === 'failed'
                            ? 'text-rose-400'
                            : 'text-[var(--nx-text-secondary)]'
                      }
                    >
                      {rule.last_status}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleRunNow(rule)}
                    className="flex items-center gap-1 rounded-xl bg-violet-600/90 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500"
                  >
                    <Play className="h-3 w-3" />
                    <span>{zh ? '立即执行' : 'Run Now'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteRule(rule)}
                    className="rounded-xl p-1.5 text-[var(--nx-text-muted)] hover:bg-rose-500/15 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: Notifications & Daily AI Usage Reports */}
      {activeTab === 'notifications' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="nx-card max-h-[540px] overflow-y-auto rounded-2xl p-3.5 lg:col-span-5 space-y-2">
            {notifications.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--nx-text-muted)]">
                {zh
                  ? '暂无通知或日报。可在「规则引擎」点击「每日 AI 使用量与费用报告 → 立即执行」立刻生成今日完整报告！'
                  : 'No notifications yet. Run the Daily AI Usage Report rule to generate one immediately.'}
              </div>
            ) : (
              notifications.map((n) => {
                const selected = selectedNotification?.id === n.id;
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => void handleMarkRead(n)}
                    className={`w-full rounded-xl p-3.5 text-left transition ${
                      selected
                        ? 'bg-violet-500/15 shadow-[inset_0_0_0_1px_rgba(139,92,246,0.4)]'
                        : 'nx-surface-elevated hover:border-[var(--nx-border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--nx-text)]">
                        {n.severity === 'warning' || n.severity === 'error' ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                        ) : (
                          <FileBarChart2 className="h-3.5 w-3.5 text-violet-400 shrink-0" />
                        )}
                        <span className="truncate">{n.title}</span>
                      </span>
                      {!n.is_read && <span className="h-2 w-2 shrink-0 rounded-full bg-violet-400" />}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-[var(--nx-text-muted)]">{n.body}</p>
                    <div className="nx-mono mt-1.5 text-[10px] text-[var(--nx-text-muted)]">
                      {new Date(n.created_at).toLocaleString()} · {n.category}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="nx-card rounded-2xl p-5 lg:col-span-7">
            {selectedNotification ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--nx-border)] pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--nx-text)]">{selectedNotification.title}</h3>
                    <div className="nx-mono mt-1 text-[11px] text-[var(--nx-text-muted)]">
                      {new Date(selectedNotification.created_at).toLocaleString()} · category: {selectedNotification.category}
                    </div>
                  </div>
                  {selectedNotification.report_markdown && (
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(selectedNotification.report_markdown!);
                        onToast(zh ? '完整 Markdown 日报已复制' : 'Report Markdown copied', 'success');
                      }}
                      className="nx-surface-elevated flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs text-violet-300"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{zh ? '复制 Markdown 报告' : 'Copy Markdown'}</span>
                    </button>
                  )}
                </div>

                <p className="text-xs leading-relaxed text-[var(--nx-text-secondary)]">{selectedNotification.body}</p>

                {selectedNotification.report_markdown && (
                  <pre className="nx-mono max-h-[380px] overflow-auto rounded-xl bg-black/30 p-4 text-xs leading-relaxed text-[var(--nx-text-secondary)] whitespace-pre-wrap">
                    {selectedNotification.report_markdown}
                  </pre>
                )}
              </div>
            ) : (
              <div className="flex h-72 items-center justify-center text-xs text-[var(--nx-text-muted)]">
                {zh ? '选择左侧任意通知或使用日报查看完整内容' : 'Select a notification or report to inspect'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Execution & Dedup Audit History */}
      {activeTab === 'runs' && (
        <div className="nx-card rounded-2xl p-5">
          {runs.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--nx-text-muted)]">
              {zh ? '暂无自动化执行记录' : 'No automation runs recorded yet'}
            </div>
          ) : (
            <div className="space-y-2">
              {runs.map((r) => (
                <div
                  key={r.id}
                  className="nx-surface-elevated flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[var(--nx-text)]">{r.rule_name}</span>
                      <span className="nx-mono rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] text-violet-300">
                        {r.trigger_source}
                      </span>
                      <span className="nx-mono truncate text-[10px] text-[var(--nx-text-muted)]">
                        dedup: {r.dedup_key}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--nx-text-secondary)]">{r.summary}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="nx-mono text-[10px] text-[var(--nx-text-muted)]">
                      {new Date(r.started_at).toLocaleTimeString()}
                    </span>
                    <span
                      className={`rounded-lg px-2.5 py-0.5 text-[11px] font-medium ${
                        r.status === 'succeeded'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : r.status === 'skipped_dedup'
                            ? 'bg-slate-500/20 text-slate-300'
                            : r.status === 'awaiting_approval'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
