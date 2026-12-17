import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  FileCode2,
  GitBranch,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Square,
  Terminal,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import type {
  AgentDriverType,
  AgentRecord,
  ApprovalRecord,
  ArtifactRecord,
  Locale,
  RunLogChunk,
  RunRecord,
  TaskPriority,
  TaskRecord,
} from '@nexus-ai/contracts';
import { getNexusApi } from '../lib/api';

interface AgentsViewProps {
  locale: Locale;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onDataChanged: () => void;
}

type TabId = 'tasks' | 'monitor' | 'registry';

function statusBadgeStyle(status: string): string {
  switch (status) {
    case 'ready':
    case 'succeeded':
    case 'approved':
      return 'bg-emerald-500/15 text-emerald-400';
    case 'running':
    case 'starting':
      return 'bg-indigo-500/20 text-indigo-300 animate-pulse';
    case 'awaiting_approval':
    case 'pending':
    case 'reconciling':
      return 'bg-amber-500/15 text-amber-400';
    case 'blocked':
      return 'bg-orange-500/15 text-orange-400';
    case 'failed':
    case 'missing_binary':
    case 'rejected':
      return 'bg-rose-500/15 text-rose-400';
    default:
      return 'bg-slate-500/15 text-slate-400';
  }
}

export const AgentsView: React.FC<AgentsViewProps> = ({ locale, onToast, onDataChanged }) => {
  const api = getNexusApi();
  const [tab, setTab] = useState<TabId>('tasks');
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [runLogs, setRunLogs] = useState<RunLogChunk[]>([]);
  const [artifacts, setArtifacts] = useState<ArtifactRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Modals
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [pipelineModalOpen, setPipelineModalOpen] = useState(false);
  const [agentModalOpen, setAgentModalOpen] = useState(false);

  // New Task Form
  const [tTitle, setTTitle] = useState('');
  const [tGoal, setTGoal] = useState('');
  const [tAgentId, setTAgentId] = useState('');
  const [tWorkingDir, setTWorkingDir] = useState('');
  const [tPriority, setTPriority] = useState<TaskPriority>('normal');
  const [tDependsOn, setTDependsOn] = useState<string[]>([]);
  const [tRequireApproval, setTRequireApproval] = useState(true);

  // Multi-Agent Pipeline Form
  const [pipeGoal, setPipeGoal] = useState('审查当前项目的模块边界、潜在风险并输出改进清单');
  const [pipeDir, setPipeDir] = useState('');
  const [pipeAgent1, setPipeAgent1] = useState('');
  const [pipeAgent2, setPipeAgent2] = useState('');
  const [pipeAgent3, setPipeAgent3] = useState('');

  // Custom Agent Form
  const [agName, setAgName] = useState('Local Node Script Agent');
  const [agDriver, setAgDriver] = useState<AgentDriverType>('custom-cli');
  const [agExec, setAgExec] = useState('node');
  const [agArgs, setAgArgs] = useState('-e "process.stdin.on(\'data\', d => console.log(\'Processed:\', d.toString().slice(0,120)))"');
  const [agDir, setAgDir] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [agRes, tkRes, apRes, rnRes, artRes] = await Promise.all([
        api.listAgents(),
        api.listTasks(),
        api.listApprovals(),
        api.listRuns(),
        api.listArtifacts(),
      ]);
      setAgents(agRes.items);
      setTasks(tkRes.items);
      setApprovals(apRes.items);
      setRuns(rnRes.items);
      setArtifacts(artRes.items);

      if (!tAgentId && agRes.items[0]) {
        const firstId = agRes.items[0].id;
        setTAgentId(firstId);
        setPipeAgent1(firstId);
        setPipeAgent2(agRes.items[1]?.id ?? firstId);
        setPipeAgent3(agRes.items[2]?.id ?? firstId);
      }
      if (!selectedRunId && rnRes.items[0]) {
        setSelectedRunId(rnRes.items[0].id);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load agents center', 'error');
    } finally {
      setLoading(false);
    }
  }, [api, onToast, selectedRunId, tAgentId]);

  const loadLogsForSelected = useCallback(
    async (runId: string) => {
      try {
        const res = await api.listRunLogs(runId, 0);
        setRunLogs(res.items);
      } catch {
        // ignore transient fetch error
      }
    },
    [api],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (selectedRunId) {
      void loadLogsForSelected(selectedRunId);
    }
  }, [selectedRunId, loadLogsForSelected]);

  // Real-time event listener for live streaming logs & run completions
  useEffect(() => {
    return api.onEvent((msg) => {
      if (msg.kind !== 'event' || !msg.data) return;
      const t = msg.data.type;
      if (t === 'run.log_appended' && selectedRunId && msg.data.subject.id === selectedRunId) {
        void loadLogsForSelected(selectedRunId);
      } else if (
        t === 'run.started' ||
        t === 'run.finished' ||
        t === 'task.changed' ||
        t === 'approval.requested' ||
        t === 'approval.resolved' ||
        t === 'agent.status_changed'
      ) {
        void loadAll();
        if (selectedRunId) void loadLogsForSelected(selectedRunId);
        onDataChanged();
      }
    });
  }, [api, loadAll, loadLogsForSelected, onDataChanged, selectedRunId]);

  const handleDiscover = async () => {
    setLoading(true);
    try {
      const res = await api.discoverAgents();
      setAgents(res.items);
      const readyCount = res.items.filter((a) => a.status === 'ready').length;
      onToast(
        locale === 'zh-CN'
          ? `CLI 探测完成：${readyCount} / ${res.items.length} 个智能体可执行`
          : `Discovered ${readyCount} / ${res.items.length} ready CLI agents`,
        'success',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Discovery failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateCustomAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (!agDir.trim()) throw new Error('请填写默认工作目录');
      // Parse simple space/quote args
      const parsedArgs =
        agArgs.trim().length > 0
          ? (agArgs.match(/(?:[^\s"]+|"[^"]*")+/g) ?? []).map((s) => s.replace(/^"|"$/g, ''))
          : [];
      const created = await api.createAgent({
        name: agName.trim(),
        driver_type: agDriver,
        executable: agExec.trim(),
        args_template: parsedArgs,
        working_dir: agDir.trim(),
        require_approval: true,
      });
      onToast(`${created.name} 已注册（状态：${created.status}）`, created.status === 'ready' ? 'success' : 'info');
      setAgentModalOpen(false);
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to register agent', 'error');
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.createTask({
        title: tTitle.trim(),
        goal: tGoal.trim(),
        agent_id: tAgentId,
        working_dir: tWorkingDir.trim() || undefined,
        priority: tPriority,
        require_approval: tRequireApproval,
        depends_on: tDependsOn,
        auto_queue: true,
      });
      onToast(
        res.task.status === 'awaiting_approval'
          ? '任务已创建并进入操作摘要审批队列'
          : `任务已创建（${res.task.status}）`,
        'success',
      );
      setTaskModalOpen(false);
      setTTitle('');
      setTGoal('');
      setTDependsOn([]);
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Task creation failed', 'error');
    }
  };

  const handleCreatePipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.createPipeline({
        project_goal: pipeGoal.trim(),
        working_dir: pipeDir.trim() || undefined,
        stages: [
          {
            title: '需求与现状分析',
            role_prompt: '梳理项目核心需求与边界，输出结构化需求编号清单供下游设计使用。',
            agent_id: pipeAgent1,
            require_approval: true,
          },
          {
            title: '技术架构方案',
            role_prompt: '基于上游需求清单输出模块依赖与关键接口设计方案。',
            agent_id: pipeAgent2,
            require_approval: true,
          },
          {
            title: '风险与代码审查',
            role_prompt: '核对上游架构方案与安全边界，列出潜在风险与验收检查项。',
            agent_id: pipeAgent3,
            require_approval: true,
          },
        ],
      });
      onToast(`已创建 ${res.tasks.length} 阶段多智能体 DAG 协作流水线`, 'success');
      setPipelineModalOpen(false);
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Pipeline creation failed', 'error');
    }
  };

  const handleApprovalDecision = async (approvalId: string, decision: 'approve' | 'reject') => {
    try {
      const res = await api.decideApproval(approvalId, decision, true);
      if (res.run) {
        setSelectedRunId(res.run.id);
        setTab('monitor');
        onToast('已批准并启动智能体执行', 'success');
      } else {
        onToast(decision === 'approve' ? '审批已通过（等待就绪或手动启动）' : '已拒绝并取消该任务及下游依赖', 'info');
      }
      await loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Approval decision failed', 'error');
    }
  };

  const handleStartTask = async (taskId: string) => {
    try {
      const res = await api.startTask(taskId);
      setSelectedRunId(res.run.id);
      setTab('monitor');
      onToast('任务已启动执行', 'success');
      await loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Start failed', 'error');
      await loadAll();
    }
  };

  const handleCancelRun = async (runId: string) => {
    try {
      await api.cancelRun(runId);
      onToast('已发送进程树终止指令', 'info');
      await loadAll();
      if (selectedRunId) await loadLogsForSelected(selectedRunId);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cancel failed', 'error');
    }
  };

  const handleReconcile = async (runId: string, resolution: 'failed' | 'cancelled') => {
    try {
      await api.reconcileRun(runId, resolution);
      onToast(`核查完成：已标记为 ${resolution}`, 'success');
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reconcile failed', 'error');
    }
  };

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const selectedRun = runs.find((r) => r.id === selectedRunId) ?? null;
  const selectedRunArtifacts = selectedRun ? artifacts.filter((a) => a.run_id === selectedRun.id) : [];

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 pb-10">
      {/* Top Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">
            {locale === 'zh-CN' ? '智能体管理与协作中心' : 'Nexus Agents & Orchestration'}
          </h1>
          <p className="mt-1 text-xs text-[var(--nx-text-secondary)]">
            {locale === 'zh-CN'
              ? '本机 CLI 能力探测 · DAG 多智能体显式交接 · 操作摘要审批边界 · 实时终端流监控'
              : 'CLI Capability Probing · DAG Handoff Protocol · Operation Digest Approvals · Live Monitor'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDiscover()}
            className="nx-card inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]"
          >
            <Search className="h-3.5 w-3.5 text-cyan-400" />
            {locale === 'zh-CN' ? '扫描本机 CLI' : 'Probe CLIs'}
          </button>

          <button
            type="button"
            onClick={() => setPipelineModalOpen(true)}
            className="nx-card inline-flex items-center gap-1.5 rounded-xl border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-400 hover:bg-indigo-500/20"
          >
            <Workflow className="h-3.5 w-3.5" />
            {locale === 'zh-CN' ? '多智能体协作流水线' : 'Multi-Agent Pipeline'}
          </button>

          <button
            type="button"
            onClick={() => setTaskModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-indigo-500/25 hover:bg-indigo-400"
          >
            <Plus className="h-3.5 w-3.5" />
            {locale === 'zh-CN' ? '新建任务' : 'New Task'}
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

      {/* Pending Approvals Gate Banner (A07) */}
      {pendingApprovals.length > 0 && (
        <div className="space-y-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/8 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
            <ShieldAlert className="h-4 w-4" />
            <span>
              {locale === 'zh-CN'
                ? `待人工审批操作 (${pendingApprovals.length}) — 绑定规范化操作摘要，任务目标或目录一旦改动旧审批自动失效`
                : `Pending Execution Approvals (${pendingApprovals.length})`}
            </span>
          </div>
          {pendingApprovals.map((ap) => (
            <div
              key={ap.id}
              className="nx-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[var(--nx-text)]">{ap.summary}</div>
                <div className="nx-mono mt-1 text-[10px] text-[var(--nx-text-muted)]">
                  digest:{ap.operation_digest} · rev:{ap.task_revision} · dir:{ap.working_dir}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleApprovalDecision(ap.id, 'approve')}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-400"
                >
                  <Check className="h-3.5 w-3.5" />
                  批准并执行
                </button>
                <button
                  type="button"
                  onClick={() => void handleApprovalDecision(ap.id, 'reject')}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500/25"
                >
                  <X className="h-3.5 w-3.5" />
                  拒绝
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[var(--nx-border)] pb-3">
        {(
          [
            { id: 'tasks', zh: `任务编排与协作 (${tasks.length})`, en: `Tasks & DAG (${tasks.length})`, icon: GitBranch },
            { id: 'monitor', zh: `实时执行监控 (${runs.length})`, en: `Execution Monitor (${runs.length})`, icon: Terminal },
            { id: 'registry', zh: `智能体注册中心 (${agents.length})`, en: `Agent Registry (${agents.length})`, icon: Bot },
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

      {/* TAB 1: TASK MANAGER & DAG */}
      {tab === 'tasks' && (
        <div className="space-y-3">
          {tasks.length === 0 ? (
            <div className="nx-card flex flex-col items-center justify-center rounded-2xl py-14 text-center">
              <GitBranch className="h-8 w-8 text-indigo-400" />
              <div className="mt-3 text-sm font-semibold text-[var(--nx-text)]">暂无编排任务</div>
              <p className="mt-1 max-w-md text-xs text-[var(--nx-text-muted)]">
                可点击右上角「新建任务」派发单个智能体任务，或使用「多智能体协作流水线」创建带显式产物交接与依赖阻塞隔离的 DAG 任务链。
              </p>
            </div>
          ) : (
            tasks.map((tk) => {
              const ag = agents.find((a) => a.id === tk.agent_id);
              return (
                <div key={tk.id} className="nx-card rounded-2xl p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--nx-text)]">{tk.title}</span>
                        <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium ${statusBadgeStyle(tk.status)}`}>
                          {tk.status}
                        </span>
                        <span className="nx-mono rounded bg-[var(--nx-surface-elevated)] px-2 py-0.5 text-[10px] text-[var(--nx-text-muted)]">
                          {ag?.name ?? tk.agent_id} · rev:{tk.revision} · {tk.priority}
                        </span>
                      </div>
                      <p className="mt-2 line-clamp-2 whitespace-pre-wrap text-xs text-[var(--nx-text-secondary)]">
                        {tk.goal}
                      </p>
                      <div className="nx-mono mt-2.5 flex flex-wrap items-center gap-3 text-[10px] text-[var(--nx-text-muted)]">
                        <span>ID: {tk.id}</span>
                        <span>Dir: {tk.working_dir}</span>
                        <span>Digest: {tk.operation_digest}</span>
                        {tk.depends_on.length > 0 && (
                          <span className="text-indigo-400">Depends on: {tk.depends_on.join(', ')}</span>
                        )}
                      </div>
                      {tk.blocked_reason && (
                        <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-orange-500/10 px-2.5 py-1 text-[11px] text-orange-400">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {tk.blocked_reason}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {tk.status === 'queued' && (
                        <button
                          type="button"
                          onClick={() => void handleStartTask(tk.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
                        >
                          <Play className="h-3.5 w-3.5" />
                          启动执行
                        </button>
                      )}
                      {tk.latest_run_id && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRunId(tk.latest_run_id);
                            setTab('monitor');
                          }}
                          className="nx-surface-elevated inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--nx-text)]"
                        >
                          <Terminal className="h-3.5 w-3.5 text-indigo-400" />
                          查看终端
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: LIVE EXECUTION MONITOR */}
      {tab === 'monitor' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Runs sidebar */}
          <div className="nx-card max-h-[600px] space-y-2 overflow-y-auto rounded-2xl p-4 lg:col-span-4">
            <div className="mb-2 text-xs font-semibold text-[var(--nx-text)]">执行历史 (Runs)</div>
            {runs.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--nx-text-muted)]">暂无执行记录</div>
            ) : (
              runs.map((r) => {
                const tk = tasks.find((t) => t.id === r.task_id);
                const active = r.id === selectedRunId;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedRunId(r.id)}
                    className={`flex w-full flex-col rounded-xl border p-3 text-left transition-all ${
                      active
                        ? 'border-indigo-500/50 bg-indigo-500/12'
                        : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] hover:border-[var(--nx-border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-[var(--nx-text)]">
                        {tk?.title ?? r.task_id}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${statusBadgeStyle(r.status)}`}>
                        {r.status}
                      </span>
                    </div>
                    <div className="nx-mono mt-1.5 flex items-center justify-between text-[10px] text-[var(--nx-text-muted)]">
                      <span>
                        {r.agent_name} · #{r.attempt}
                      </span>
                      <span>{r.pid ? `PID ${r.pid}` : ''}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Live Console + Artifacts */}
          <div className="space-y-4 lg:col-span-8">
            {!selectedRun ? (
              <div className="nx-card flex h-80 items-center justify-center rounded-2xl text-xs text-[var(--nx-text-muted)]">
                选择左侧一条执行记录查看实时日志与交接产物
              </div>
            ) : (
              <>
                <div className="nx-card rounded-2xl p-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="nx-mono text-xs font-semibold text-[var(--nx-text)]">{selectedRun.id}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${statusBadgeStyle(selectedRun.status)}`}>
                          {selectedRun.status}
                        </span>
                      </div>
                      <div className="nx-mono mt-1 text-[11px] text-[var(--nx-text-muted)]">
                        Agent: {selectedRun.agent_name} · Digest: {selectedRun.operation_digest}
                        {selectedRun.exit_code !== null ? ` · Exit: ${selectedRun.exit_code}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Honest disabled pause button per A10 */}
                      <button
                        type="button"
                        disabled
                        title="标准 CLI 进程不支持协议级安全暂停 (can_pause=false)，禁止伪造暂停状态"
                        className="inline-flex cursor-not-allowed items-center gap-1 rounded-xl border border-[var(--nx-border)] px-2.5 py-1.5 text-xs text-[var(--nx-text-muted)] opacity-50"
                      >
                        <Pause className="h-3.5 w-3.5" />
                        暂停 (不支持)
                      </button>

                      {(selectedRun.status === 'running' || selectedRun.status === 'starting') && (
                        <button
                          type="button"
                          onClick={() => void handleCancelRun(selectedRun.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
                        >
                          <Square className="h-3.5 w-3.5" />
                          终止进程树
                        </button>
                      )}

                      {selectedRun.status === 'reconciling' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleReconcile(selectedRun.id, 'failed')}
                            className="rounded-xl bg-amber-500/20 px-2.5 py-1.5 text-xs font-medium text-amber-300"
                          >
                            核查为失败
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReconcile(selectedRun.id, 'cancelled')}
                            className="rounded-xl bg-slate-500/20 px-2.5 py-1.5 text-xs font-medium text-slate-300"
                          >
                            核查为已取消
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Terminal Output */}
                  <div className="nx-mono h-72 overflow-y-auto rounded-xl border border-white/5 bg-[#05070b] p-3.5 text-[11px] leading-relaxed">
                    {runLogs.length === 0 ? (
                      <div className="text-slate-500">等待进程输出日志...</div>
                    ) : (
                      runLogs.map((chunk) => (
                        <div
                          key={chunk.offset}
                          className={`whitespace-pre-wrap ${
                            chunk.stream === 'stderr'
                              ? 'text-rose-400'
                              : chunk.stream === 'system'
                                ? 'text-indigo-400'
                                : 'text-slate-200'
                          }`}
                        >
                          {chunk.content}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Produced Versioned Artifacts */}
                {selectedRunArtifacts.length > 0 && (
                  <div className="nx-card rounded-2xl p-5">
                    <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[var(--nx-text)]">
                      <FileCode2 className="h-4 w-4 text-emerald-400" />
                      <span>版本化交接产物 (Artifacts — 自动供下游依赖任务读取)</span>
                    </div>
                    {selectedRunArtifacts.map((art) => (
                      <div key={art.id} className="nx-surface-elevated rounded-xl p-3">
                        <div className="nx-mono mb-1.5 flex items-center justify-between text-[10px] text-[var(--nx-text-muted)]">
                          <span>{art.name} ({art.media_type})</span>
                          <span>sha256:{art.sha256.slice(0, 16)}</span>
                        </div>
                        <pre className="nx-mono max-h-48 overflow-y-auto whitespace-pre-wrap text-[11px] text-[var(--nx-text)]">
                          {art.content}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: AGENT REGISTRY */}
      {tab === 'registry' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setAgentModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
            >
              <Plus className="h-3.5 w-3.5" />
              注册自定义 CLI 智能体
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {agents.map((ag) => (
              <div key={ag.id} className="nx-card flex flex-col justify-between rounded-2xl p-5">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[var(--nx-text)]">{ag.name}</div>
                      <div className="nx-mono mt-0.5 text-[11px] text-[var(--nx-text-muted)]">
                        {ag.driver_type} · cmd: {ag.executable}
                      </div>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium ${statusBadgeStyle(ag.status)}`}>
                      {ag.status}
                    </span>
                  </div>

                  <div className="nx-mono mt-3 space-y-1 text-[11px] text-[var(--nx-text-secondary)]">
                    <div className="truncate">Path: {ag.resolved_path ?? '未安装'}</div>
                    <div>Version: {ag.version ?? '—'}</div>
                    <div className="truncate">WorkDir: {ag.working_dir}</div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <span className={`nx-mono rounded px-2 py-0.5 text-[10px] ${ag.capabilities.can_execute ? 'bg-emerald-500/12 text-emerald-400' : 'bg-slate-500/15 text-slate-400'}`}>
                      execute:{String(ag.capabilities.can_execute)}
                    </span>
                    <span className={`nx-mono rounded px-2 py-0.5 text-[10px] ${ag.capabilities.can_cancel ? 'bg-emerald-500/12 text-emerald-400' : 'bg-slate-500/15 text-slate-400'}`}>
                      cancel:{String(ag.capabilities.can_cancel)}
                    </span>
                    <span className="nx-mono rounded bg-slate-500/15 px-2 py-0.5 text-[10px] text-[var(--nx-text-muted)]">
                      pause:{String(ag.capabilities.can_pause)}
                    </span>
                  </div>

                  {ag.last_error && (
                    <div className="mt-3 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-400">
                      {ag.last_error}
                    </div>
                  )}
                </div>

                {ag.driver_type === 'custom-cli' && (
                  <div className="mt-4 flex justify-end border-t border-[var(--nx-border)] pt-3">
                    <button
                      type="button"
                      onClick={() => void api.deleteAgent(ag.id).then(() => loadAll())}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-rose-400 hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      移除
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODAL: New Task */}
      {taskModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form onSubmit={(e) => void handleCreateTask(e)} className="nx-card w-full max-w-lg space-y-4 rounded-3xl p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--nx-text)]">创建智能体任务</h3>
              <button type="button" onClick={() => setTaskModalOpen(false)} className="text-[var(--nx-text-muted)]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[var(--nx-text-secondary)]">任务标题</label>
                <input
                  value={tTitle}
                  onChange={(e) => setTTitle(e.target.value)}
                  required
                  placeholder="例如：分析 packages/storage 索引性能"
                  className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">分配智能体</label>
                  <select
                    value={tAgentId}
                    onChange={(e) => setTAgentId(e.target.value)}
                    className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  >
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.status})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">优先级</label>
                  <select
                    value={tPriority}
                    onChange={(e) => setTPriority(e.target.value as TaskPriority)}
                    className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  >
                    <option value="low">Low</option>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[var(--nx-text-secondary)]">工作目录（可选，默认使用智能体目录）</label>
                <input
                  value={tWorkingDir}
                  onChange={(e) => setTWorkingDir(e.target.value)}
                  placeholder="C:\Projects\my-app"
                  className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                />
              </div>

              <div>
                <label className="block text-[var(--nx-text-secondary)]">任务说明（通过标准输入安全传递给智能体）</label>
                <textarea
                  rows={4}
                  value={tGoal}
                  onChange={(e) => setTGoal(e.target.value)}
                  required
                  className="nx-surface-elevated mt-1 w-full rounded-xl p-3 text-[var(--nx-text)]"
                />
              </div>

              {tasks.length > 0 && (
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">前置依赖任务（可选，支持 DAG 产物交接）</label>
                  <div className="mt-1 max-h-24 space-y-1 overflow-y-auto rounded-xl border border-[var(--nx-border)] p-2">
                    {tasks.slice(0, 8).map((existing) => (
                      <label key={existing.id} className="flex items-center gap-2 text-[11px]">
                        <input
                          type="checkbox"
                          checked={tDependsOn.includes(existing.id)}
                          onChange={(e) =>
                            setTDependsOn((prev) =>
                              e.target.checked ? [...prev, existing.id] : prev.filter((x) => x !== existing.id),
                            )
                          }
                        />
                        <span className="truncate">{existing.title} ({existing.status})</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  checked={tRequireApproval}
                  onChange={(e) => setTRequireApproval(e.target.checked)}
                />
                <span>启动前需要桌面端人工审批（绑定操作摘要 SHA-256）</span>
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setTaskModalOpen(false)} className="nx-surface-elevated rounded-xl px-4 py-2 text-xs">
                取消
              </button>
              <button type="submit" className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white">
                创建任务
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Multi-Agent Pipeline */}
      {pipelineModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form onSubmit={(e) => void handleCreatePipeline(e)} className="nx-card w-full max-w-lg space-y-4 rounded-3xl p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--nx-text)]">创建三阶段多智能体协作流水线</h3>
              <button type="button" onClick={() => setPipelineModalOpen(false)} className="text-[var(--nx-text-muted)]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[var(--nx-text-secondary)]">协作总目标</label>
                <textarea
                  rows={3}
                  value={pipeGoal}
                  onChange={(e) => setPipeGoal(e.target.value)}
                  required
                  className="nx-surface-elevated mt-1 w-full rounded-xl p-3 text-[var(--nx-text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--nx-text-secondary)]">项目工作目录（可选）</label>
                <input
                  value={pipeDir}
                  onChange={(e) => setPipeDir(e.target.value)}
                  placeholder="C:\Projects\my-app"
                  className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                />
              </div>
              {[
                { label: '阶段 1：需求与现状分析 Agent', val: pipeAgent1, set: setPipeAgent1 },
                { label: '阶段 2：技术架构方案 Agent（依赖阶段 1 产物）', val: pipeAgent2, set: setPipeAgent2 },
                { label: '阶段 3：风险与代码审查 Agent（依赖阶段 2 产物）', val: pipeAgent3, set: setPipeAgent3 },
              ].map((st) => (
                <div key={st.label}>
                  <label className="block text-[var(--nx-text-secondary)]">{st.label}</label>
                  <select
                    value={st.val}
                    onChange={(e) => st.set(e.target.value)}
                    className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  >
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.status})
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPipelineModalOpen(false)} className="nx-surface-elevated rounded-xl px-4 py-2 text-xs">
                取消
              </button>
              <button type="submit" className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white">
                生成 DAG 协作任务
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Register Custom CLI Agent */}
      {agentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form onSubmit={(e) => void handleCreateCustomAgent(e)} className="nx-card w-full max-w-md space-y-4 rounded-3xl p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--nx-text)]">注册自定义 CLI 智能体</h3>
              <button type="button" onClick={() => setAgentModalOpen(false)} className="text-[var(--nx-text-muted)]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[var(--nx-text-secondary)]">显示名称</label>
                <input
                  value={agName}
                  onChange={(e) => setAgName(e.target.value)}
                  required
                  className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--nx-text-secondary)]">驱动协议</label>
                <select
                  value={agDriver}
                  onChange={(e) => setAgDriver(e.target.value as AgentDriverType)}
                  className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                >
                  <option value="custom-cli">Custom CLI (stdin prompt)</option>
                  <option value="claude-code">Claude Code Wrapper</option>
                  <option value="codex">Codex Wrapper</option>
                  <option value="gemini-cli">Gemini CLI Wrapper</option>
                </select>
              </div>
              <div>
                <label className="block text-[var(--nx-text-secondary)]">可执行命令或绝对路径</label>
                <input
                  value={agExec}
                  onChange={(e) => setAgExec(e.target.value)}
                  required
                  className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--nx-text-secondary)]">启动参数模板（可选）</label>
                <input
                  value={agArgs}
                  onChange={(e) => setAgArgs(e.target.value)}
                  className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--nx-text-secondary)]">默认工作目录</label>
                <input
                  value={agDir}
                  placeholder="C:\Projects\my-app"
                  onChange={(e) => setAgDir(e.target.value)}
                  required
                  className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAgentModalOpen(false)} className="nx-surface-elevated rounded-xl px-4 py-2 text-xs">
                取消
              </button>
              <button type="submit" className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white">
                探测并注册
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
