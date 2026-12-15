import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Copy,
  FileCode2,
  FilePlus2,
  FileText,
  FolderKanban,
  FolderOpen,
  GitBranch,
  Layers,
  Link2Off,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  AgentRecord,
  ContextManifestRecord,
  Locale,
  ModuleId,
  TaskRecord,
  WorkspaceDocRecord,
  WorkspaceFileEntry,
  WorkspaceRecord,
} from '@nexus-ai/contracts';
import { getNexusApi } from '../lib/api';

interface WorkspacesViewProps {
  locale: Locale;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onNavigate?: (moduleId: ModuleId) => void;
}

type WsTab = 'docs' | 'manifests' | 'files' | 'tasks';

function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes === undefined) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const WorkspacesView: React.FC<WorkspacesViewProps> = ({ locale, onToast, onNavigate }) => {
  const api = getNexusApi();
  const zh = locale === 'zh-CN';

  const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [selectedWsId, setSelectedWsId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WsTab>('docs');
  const [loading, setLoading] = useState(false);

  // Selected workspace details
  const [documents, setDocuments] = useState<WorkspaceDocRecord[]>([]);
  const [selectedDocName, setSelectedDocName] = useState<string>('PROJECT.md');
  const [manifests, setManifests] = useState<ContextManifestRecord[]>([]);
  const [selectedManifestId, setSelectedManifestId] = useState<string | null>(null);
  const [topFiles, setTopFiles] = useState<WorkspaceFileEntry[]>([]);
  const [wsTasks, setWsTasks] = useState<TaskRecord[]>([]);
  const [agents, setAgents] = useState<AgentRecord[]>([]);

  // Create workspace form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPath, setNewPath] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [scaffoldOnCreate, setScaffoldOnCreate] = useState(false);

  // Context manifest builder state
  const [checkedDocs, setCheckedDocs] = useState<string[]>([
    'PROJECT.md',
    'ARCHITECTURE.md',
    'TASKS.md',
    'DECISIONS.md',
    'AGENTS.md',
  ]);
  const [authMode, setAuthMode] = useState<'all' | 'custom'>('all');
  const [authorizedAgentIds, setAuthorizedAgentIds] = useState<string[]>([]);
  const [customInstruction, setCustomInstruction] = useState('');

  // Quick dispatch agent task with context manifest
  const [dispatchAgentId, setDispatchAgentId] = useState('');
  const [dispatchTitle, setDispatchTitle] = useState('');
  const [dispatchGoal, setDispatchGoal] = useState('');

  const loadWorkspaceDetail = useCallback(
    async (wsId: string) => {
      try {
        const detail = await api.getWorkspaceDetail(wsId);
        setDocuments(detail.documents);
        setManifests(detail.manifests);
        setTopFiles(detail.top_files);
        setWsTasks(detail.tasks);

        const firstExisting = detail.documents.find((d) => d.exists_on_disk);
        if (firstExisting) {
          setSelectedDocName((prev) =>
            detail.documents.some((d) => d.doc_name === prev && d.exists_on_disk) ? prev : firstExisting.doc_name,
          );
        }
        if (detail.manifests.length > 0) {
          setSelectedManifestId((prev) =>
            prev && detail.manifests.some((m) => m.id === prev) ? prev : detail.manifests[0]!.id,
          );
        } else {
          setSelectedManifestId(null);
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Failed to load workspace detail', 'error');
      }
    },
    [api, onToast],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [wsRes, agRes] = await Promise.all([api.listWorkspaces(), api.listAgents()]);
      setWorkspaces(wsRes.items);
      setAgents(agRes.items);
      if (agRes.items.length > 0 && !dispatchAgentId) {
        const readyAg = agRes.items.find((a) => a.status === 'ready') ?? agRes.items[0]!;
        setDispatchAgentId(readyAg.id);
      }

      const targetId =
        selectedWsId && wsRes.items.some((w) => w.id === selectedWsId)
          ? selectedWsId
          : (wsRes.items[0]?.id ?? null);
      setSelectedWsId(targetId);
      if (targetId) {
        await loadWorkspaceDetail(targetId);
      } else {
        setDocuments([]);
        setManifests([]);
        setTopFiles([]);
        setWsTasks([]);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load workspaces', 'error');
    } finally {
      setLoading(false);
    }
  }, [api, dispatchAgentId, loadWorkspaceDetail, onToast, selectedWsId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeWorkspace = workspaces.find((w) => w.id === selectedWsId) ?? null;
  const activeDoc = documents.find((d) => d.doc_name === selectedDocName) ?? documents[0] ?? null;
  const activeManifest = manifests.find((m) => m.id === selectedManifestId) ?? manifests[0] ?? null;

  const handlePickDirectory = async () => {
    try {
      const picked = await api.pickDirectory();
      if (picked) {
        setNewPath(picked);
        if (!newName.trim()) {
          const parts = picked.replace(/[\\/]+$/, '').split(/[\\/]/);
          setNewName(parts[parts.length - 1] || 'My Project');
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Directory dialog unavailable', 'error');
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newPath.trim()) {
      onToast(zh ? '请填写项目名称和本地目录路径' : 'Name and root path are required', 'error');
      return;
    }
    setLoading(true);
    try {
      const res = await api.createWorkspace({
        name: newName.trim(),
        root_path: newPath.trim(),
        description: newDesc.trim() || null,
        scaffold_missing_docs: scaffoldOnCreate,
      });
      setShowCreateForm(false);
      setNewName('');
      setNewPath('');
      setNewDesc('');
      setScaffoldOnCreate(false);
      setSelectedWsId(res.workspace.id);
      await loadAll();
      await loadWorkspaceDetail(res.workspace.id);
      onToast(
        res.scaffolded_docs.length > 0
          ? `已关联工作空间，并安全初始化缺失文档：${res.scaffolded_docs.join(', ')}`
          : zh
            ? `已只读关联工作空间「${res.workspace.name}」`
            : `Linked workspace ${res.workspace.name}`,
        'success',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create workspace', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleReindex = async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    try {
      await api.indexWorkspace(activeWorkspace.id);
      await loadAll();
      onToast(zh ? '已重新扫描项目文档、SHA-256 指纹与任务进度' : 'Workspace re-indexed', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Re-index failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleScaffoldMissing = async () => {
    if (!activeWorkspace) return;
    try {
      const res = await api.scaffoldWorkspaceDocs(activeWorkspace.id);
      await loadAll();
      onToast(
        res.created_files.length > 0
          ? `已安全补齐缺失文档（未触碰任何已有文件）：${res.created_files.join(', ')}`
          : zh
            ? '所有核心标准文档均已存在，无需补齐'
            : 'All standard documents already exist',
        'success',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Scaffold failed', 'error');
    }
  };

  const handleUnlinkWorkspace = async (ws: WorkspaceRecord) => {
    try {
      await api.removeWorkspace(ws.id);
      if (selectedWsId === ws.id) setSelectedWsId(null);
      await loadAll();
      onToast(
        zh
          ? `已解除「${ws.name}」关联（本地磁盘源码与文档 100% 保留未改动）`
          : `Unlinked ${ws.name} (local project files untouched)`,
        'info',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unlink failed', 'error');
    }
  };

  const handleBuildManifest = async () => {
    if (!activeWorkspace) return;
    const validSelected = checkedDocs.filter((name) =>
      documents.some((d) => d.doc_name === name && d.exists_on_disk),
    );
    if (validSelected.length === 0) {
      onToast(zh ? '请至少勾选一份磁盘上已存在的项目文档' : 'Select at least one existing document', 'error');
      return;
    }
    try {
      const manifest = await api.createContextManifest(activeWorkspace.id, {
        included_docs: validSelected,
        authorized_agents: authMode === 'all' ? ['*'] : authorizedAgentIds,
        ...(customInstruction.trim() ? { custom_instruction: customInstruction.trim() } : {}),
      });
      await loadAll();
      setSelectedManifestId(manifest.id);
      onToast(
        zh
          ? `已生成受控上下文清单 v${manifest.version}（约 ${manifest.token_estimate.toLocaleString()} Tokens）`
          : `Created Context Manifest v${manifest.version}`,
        'success',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to build context manifest', 'error');
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    onToast(zh ? `${label}已复制到剪贴板` : `${label} copied`, 'success');
  };

  const handleDispatchWithContext = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !dispatchAgentId || !dispatchTitle.trim() || !dispatchGoal.trim()) {
      onToast(zh ? '请选择 Agent 并填写任务标题与目标' : 'Select agent and fill title & goal', 'error');
      return;
    }
    try {
      const created = await api.createTask({
        title: dispatchTitle.trim(),
        goal: dispatchGoal.trim(),
        agent_id: dispatchAgentId,
        working_dir: activeWorkspace.root_path,
        priority: 'high',
        workspace_id: activeWorkspace.id,
        context_manifest_id: activeManifest?.id ?? null,
        depends_on: [],
        auto_queue: true,
      });
      setDispatchTitle('');
      setDispatchGoal('');
      await loadWorkspaceDetail(activeWorkspace.id);
      onToast(
        zh
          ? `任务「${created.task.title}」已创建并自动注入项目上下文${activeManifest ? ` (v${activeManifest.version})` : ''}`
          : `Task created with workspace context`,
        'success',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Task dispatch failed', 'error');
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--nx-text)]">
              {zh ? '项目工作空间 (Nexus Workspaces)' : 'Project Workspaces'}
            </h1>
            <span className="rounded-full border border-violet-500/30 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-300">
              V0.5 Context Hub
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--nx-text-muted)]">
            {zh
              ? '只读索引项目工程记忆文档，构建带 SHA-256 指纹的多 Agent 共享上下文清单（移除工作空间仅解除关联，绝不删除本地源码）'
              : 'Read-only project memory indexing & SHA-256 versioned multi-agent context manifests'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {activeWorkspace && (
            <button
              type="button"
              onClick={handleReindex}
              disabled={loading}
              className="nx-surface-elevated flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-[var(--nx-text)] transition hover:border-[var(--nx-border-strong)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-violet-400 ${loading ? 'animate-spin' : ''}`} />
              <span>{zh ? '刷新文档索引' : 'Re-index'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{zh ? '关联本地项目' : 'Link Project'}</span>
          </button>
        </div>
      </div>

      {/* Create / Link Workspace Drawer */}
      {showCreateForm && (
        <form onSubmit={handleCreateWorkspace} className="nx-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--nx-text)]">
              <FolderOpen className="h-4 w-4 text-violet-400" />
              <span>{zh ? '关联本地工程目录' : 'Link Local Project Directory'}</span>
            </div>
            <span className="flex items-center gap-1 text-[11px] text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              {zh ? '安全保护：默认纯只读扫描，自动跳过 .env 与密钥文件' : 'Read-only scan; skips .env & secrets'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="md:col-span-4">
              <label className="mb-1 block text-[11px] font-medium text-[var(--nx-text-secondary)]">
                {zh ? '项目名称' : 'Project Name'}
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="例如：Nexus AI 智枢"
                className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)] outline-none focus:border-violet-500"
              />
            </div>

            <div className="md:col-span-8">
              <label className="mb-1 block text-[11px] font-medium text-[var(--nx-text-secondary)]">
                {zh ? '本地项目根目录路径' : 'Local Root Directory'}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newPath}
                  onChange={(e) => setNewPath(e.target.value)}
                  placeholder="C:\Projects\my-app"
                  className="nx-surface-elevated nx-mono flex-1 rounded-xl px-3 py-2 text-xs text-[var(--nx-text)] outline-none focus:border-violet-500"
                />
                <button
                  type="button"
                  onClick={handlePickDirectory}
                  className="nx-surface-elevated shrink-0 rounded-xl px-3 py-2 text-xs font-medium text-violet-300 hover:border-violet-500/50"
                >
                  {zh ? '浏览选择...' : 'Browse...'}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-12 items-center">
            <div className="md:col-span-7">
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder={zh ? '项目简介（可选，供多 Agent 快速理解背景）' : 'Optional description'}
                className="nx-surface-elevated w-full rounded-xl px-3 py-2 text-xs text-[var(--nx-text)] outline-none focus:border-violet-500"
              />
            </div>
            <label className="md:col-span-5 flex items-center gap-2 text-xs text-[var(--nx-text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={scaffoldOnCreate}
                onChange={(e) => setScaffoldOnCreate(e.target.checked)}
                className="rounded border-[var(--nx-border)] accent-violet-500"
              />
              <span>{zh ? '补齐缺失标准文档（仅新建不存在的文件，绝不覆盖）' : 'Create missing standard docs (never overwrite)'}</span>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="nx-surface-elevated rounded-xl px-3.5 py-1.5 text-xs text-[var(--nx-text-secondary)]"
            >
              {zh ? '取消' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="rounded-xl bg-violet-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-violet-500"
            >
              {zh ? '确认关联并索引' : 'Link & Index'}
            </button>
          </div>
        </form>
      )}

      {/* Workspace Cards Strip */}
      {workspaces.length === 0 ? (
        <div className="nx-card flex flex-col items-center justify-center rounded-2xl p-12 text-center">
          <FolderKanban className="mb-3 h-10 w-10 text-violet-400/70" />
          <h3 className="text-sm font-semibold text-[var(--nx-text)]">
            {zh ? '暂未关联本地项目工作空间' : 'No Project Workspaces Linked Yet'}
          </h3>
          <p className="mt-1 max-w-md text-xs text-[var(--nx-text-muted)]">
            {zh
              ? '点击右上角「关联本地项目」，智枢将自动只读索引 PROJECT.md / ARCHITECTURE.md / TASKS.md 等文档，让 Claude Code、Codex 与 Gemini 共享统一项目记忆。'
              : 'Link a local directory to index PROJECT.md, ARCHITECTURE.md, TASKS.md and share versioned context across agents.'}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            {workspaces.map((ws) => {
              const selected = ws.id === selectedWsId;
              const totalTasks = ws.progress.completed_items + ws.progress.pending_items;
              return (
                <div
                  key={ws.id}
                  onClick={() => {
                    setSelectedWsId(ws.id);
                    void loadWorkspaceDetail(ws.id);
                  }}
                  className={`nx-card cursor-pointer rounded-2xl p-4 transition ${
                    selected
                      ? 'border-violet-500/60 bg-violet-500/[0.07] shadow-[0_0_24px_rgba(139,92,246,0.16)]'
                      : 'hover:border-[var(--nx-border-strong)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-[var(--nx-text)]">{ws.name}</span>
                        {ws.git_branch && (
                          <span className="nx-mono inline-flex items-center gap-1 rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-300">
                            <GitBranch className="h-2.5 w-2.5" />
                            {ws.git_branch}
                          </span>
                        )}
                      </div>
                      <div className="nx-mono mt-1 truncate text-[11px] text-[var(--nx-text-muted)]" title={ws.root_path}>
                        {ws.root_path}
                      </div>
                    </div>

                    <button
                      type="button"
                      title={zh ? '仅解除智枢关联（不删除任何本地文件）' : 'Unlink workspace (keeps all disk files)'}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleUnlinkWorkspace(ws);
                      }}
                      className="rounded-lg p-1.5 text-[var(--nx-text-muted)] transition hover:bg-rose-500/15 hover:text-rose-400"
                    >
                      <Link2Off className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Tech stack tags */}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {ws.tech_stack.length > 0 ? (
                      ws.tech_stack.slice(0, 5).map((t) => (
                        <span
                          key={t}
                          className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2 py-0.5 text-[10px] text-[var(--nx-text-secondary)]"
                        >
                          {t}
                        </span>
                      ))
                    ) : (
                      <span className="text-[10px] text-[var(--nx-text-muted)]">General Project</span>
                    )}
                  </div>

                  {/* Progress & Manifest badge */}
                  <div className="mt-3.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[var(--nx-text-muted)]">
                        {zh ? `文档 ${ws.doc_count}/8 · 上下文 v${ws.latest_manifest_version}` : `Docs ${ws.doc_count}/8 · Manifest v${ws.latest_manifest_version}`}
                      </span>
                      <span className="nx-mono font-medium text-violet-300">
                        {totalTasks > 0 ? `${ws.progress.completed_items}/${totalTasks} (${ws.progress.percent}%)` : '—'}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--nx-surface-elevated)]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all"
                        style={{ width: `${Math.min(100, ws.progress.percent)}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Workspace 4-Tab Workbench */}
          {activeWorkspace && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--nx-border)] pb-3">
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'docs', zh: '工程记忆文档', en: 'Project Docs', icon: FileText },
                      { id: 'manifests', zh: '多 Agent 上下文清单', en: 'Context Manifests', icon: Layers },
                      { id: 'files', zh: '目录概览与进度', en: 'Files & Progress', icon: FileCode2 },
                      { id: 'tasks', zh: `关联 Agent 任务 (${wsTasks.length})`, en: `Agent Tasks (${wsTasks.length})`, icon: Bot },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                          active
                            ? 'bg-violet-500/18 text-violet-300 shadow-[inset_0_0_0_1px_rgba(139,92,246,0.35)]'
                            : 'text-[var(--nx-text-secondary)] hover:bg-[var(--nx-surface-elevated)] hover:text-[var(--nx-text)]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{zh ? tab.zh : tab.en}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleScaffoldMissing}
                  className="nx-surface-elevated flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-medium text-emerald-400 hover:border-emerald-500/40"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  <span>{zh ? '安全补齐缺失标准文档 (wx 不覆盖)' : 'Scaffold Missing Docs (Safe)'}</span>
                </button>
              </div>

              {/* TAB 1: Project Documents */}
              {activeTab === 'docs' && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="nx-card rounded-2xl p-3.5 lg:col-span-4 space-y-1.5">
                    <div className="px-2 py-1 text-[11px] font-semibold text-[var(--nx-text-muted)] uppercase">
                      {zh ? '标准架构与记忆文件 (8)' : 'Standard Memory Files'}
                    </div>
                    {documents.map((doc) => {
                      const active = activeDoc?.doc_name === doc.doc_name;
                      return (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => setSelectedDocName(doc.doc_name)}
                          className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                            active
                              ? 'bg-violet-500/15 text-violet-200 shadow-[inset_0_0_0_1px_rgba(139,92,246,0.35)]'
                              : 'hover:bg-[var(--nx-surface-elevated)] text-[var(--nx-text-secondary)]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="nx-mono truncate text-xs font-medium text-[var(--nx-text)]">
                              {doc.doc_name}
                            </div>
                            <div className="nx-mono mt-0.5 text-[10px] text-[var(--nx-text-muted)]">
                              {doc.exists_on_disk
                                ? `${formatBytes(doc.size_bytes)} · sha256:${(doc.sha256 ?? '').slice(0, 8)}`
                                : zh
                                  ? '磁盘未创建'
                                  : 'Not created on disk'}
                            </div>
                          </div>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                              doc.exists_on_disk
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-[var(--nx-surface-elevated)] text-[var(--nx-text-muted)]'
                            }`}
                          >
                            {doc.exists_on_disk ? (zh ? '已索引' : 'Indexed') : zh ? '缺失' : 'Missing'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="nx-card flex flex-col rounded-2xl p-5 lg:col-span-8">
                    {activeDoc && activeDoc.exists_on_disk ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nx-border)] pb-3">
                          <div>
                            <div className="nx-mono text-sm font-semibold text-[var(--nx-text)]">
                              {activeDoc.doc_name}
                            </div>
                            <div className="nx-mono mt-0.5 text-[11px] text-[var(--nx-text-muted)]">
                              SHA-256: {activeDoc.sha256} · {formatBytes(activeDoc.size_bytes)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopyText(activeDoc.content ?? '', activeDoc.doc_name)}
                            className="nx-surface-elevated flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs text-[var(--nx-text)] hover:border-violet-500/50"
                          >
                            <Copy className="h-3.5 w-3.5 text-violet-400" />
                            <span>{zh ? '复制全文' : 'Copy'}</span>
                          </button>
                        </div>
                        <pre className="nx-mono mt-4 max-h-[460px] flex-1 overflow-auto rounded-xl bg-black/30 p-4 text-xs leading-relaxed text-[var(--nx-text-secondary)] whitespace-pre-wrap">
                          {activeDoc.content}
                        </pre>
                      </>
                    ) : (
                      <div className="flex h-72 flex-col items-center justify-center text-center">
                        <FileText className="mb-2 h-8 w-8 text-[var(--nx-text-muted)]" />
                        <p className="text-xs text-[var(--nx-text-secondary)]">
                          {zh
                            ? `${activeDoc?.doc_name ?? '该文档'} 当前在项目目录中不存在。可点击右上角「安全补齐缺失标准文档」一键初始化。`
                            : 'This standard document does not exist on disk yet.'}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: Multi-Agent Context Manifests */}
              {activeTab === 'manifests' && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  {/* Left: Builder */}
                  <div className="nx-card rounded-2xl p-5 lg:col-span-5 space-y-4">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--nx-text)]">
                        {zh ? '构建版本化共享上下文包' : 'Build Versioned Context Manifest'}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-[var(--nx-text-muted)]">
                        {zh
                          ? '选择允许共享给不同 AI / Agent 的核心文档，生成带哈希校验的只读快照'
                          : 'Bundle selected project docs with SHA-256 verification and agent access control'}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-[var(--nx-text-secondary)]">
                        {zh ? '1. 勾选纳入上下文的文档' : '1. Included Documents'}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {documents
                          .filter((d) => d.exists_on_disk)
                          .map((doc) => {
                            const checked = checkedDocs.includes(doc.doc_name);
                            return (
                              <label
                                key={doc.id}
                                className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs transition ${
                                  checked
                                    ? 'border-violet-500/50 bg-violet-500/12 text-[var(--nx-text)]'
                                    : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-text-muted)]'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setCheckedDocs((prev) =>
                                        prev.includes(doc.doc_name)
                                          ? prev.filter((x) => x !== doc.doc_name)
                                          : [...prev, doc.doc_name],
                                      )
                                    }
                                    className="accent-violet-500"
                                  />
                                  <span className="nx-mono truncate">{doc.doc_name}</span>
                                </span>
                                <span className="nx-mono text-[10px] opacity-75">{formatBytes(doc.size_bytes)}</span>
                              </label>
                            );
                          })}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-[11px] font-medium text-[var(--nx-text-secondary)]">
                        {zh ? '2. Agent 访问授权范围' : '2. Agent Authorization Scope'}
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setAuthMode('all')}
                          className={`flex-1 rounded-xl border px-3 py-1.5 text-xs ${
                            authMode === 'all'
                              ? 'border-violet-500/50 bg-violet-500/15 text-violet-200'
                              : 'border-[var(--nx-border)] text-[var(--nx-text-muted)]'
                          }`}
                        >
                          {zh ? '授权所有受管 Agent (*)' : 'All Managed Agents (*)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setAuthMode('custom')}
                          className={`flex-1 rounded-xl border px-3 py-1.5 text-xs ${
                            authMode === 'custom'
                              ? 'border-violet-500/50 bg-violet-500/15 text-violet-200'
                              : 'border-[var(--nx-border)] text-[var(--nx-text-muted)]'
                          }`}
                        >
                          {zh ? '仅指定白名单 Agent' : 'Specific Agents Only'}
                        </button>
                      </div>

                      {authMode === 'custom' && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {agents.map((ag) => {
                            const allowed = authorizedAgentIds.includes(ag.id);
                            return (
                              <button
                                key={ag.id}
                                type="button"
                                onClick={() =>
                                  setAuthorizedAgentIds((prev) =>
                                    prev.includes(ag.id) ? prev.filter((x) => x !== ag.id) : [...prev, ag.id],
                                  )
                                }
                                className={`rounded-lg border px-2.5 py-1 text-[11px] ${
                                  allowed
                                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                                    : 'border-[var(--nx-border)] text-[var(--nx-text-muted)]'
                                }`}
                              >
                                {ag.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="mb-1 text-[11px] font-medium text-[var(--nx-text-secondary)]">
                        {zh ? '3. 跨智能体统一协作规范（可选）' : '3. Shared Instruction (Optional)'}
                      </div>
                      <textarea
                        rows={2}
                        value={customInstruction}
                        onChange={(e) => setCustomInstruction(e.target.value)}
                        placeholder={zh ? '例如：遵守架构红线，不覆盖已有配置，完成后更新 TASKS.md' : 'e.g. Follow architecture rules...'}
                        className="nx-surface-elevated w-full rounded-xl p-2.5 text-xs text-[var(--nx-text)] outline-none focus:border-violet-500"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleBuildManifest()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 py-2.5 text-xs font-semibold text-white shadow-lg shadow-violet-600/20 hover:brightness-110"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {zh
                          ? `生成上下文清单 v${activeWorkspace.latest_manifest_version + 1}`
                          : `Generate Manifest v${activeWorkspace.latest_manifest_version + 1}`}
                      </span>
                    </button>
                  </div>

                  {/* Right: Manifest Viewer + Quick Agent Dispatch */}
                  <div className="space-y-4 lg:col-span-7">
                    <div className="nx-card rounded-2xl p-5 space-y-3">
                      {activeManifest ? (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <select
                                value={activeManifest.id}
                                onChange={(e) => setSelectedManifestId(e.target.value)}
                                className="nx-surface-elevated nx-mono rounded-xl px-2.5 py-1.5 text-xs text-[var(--nx-text)] outline-none"
                              >
                                {manifests.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    v{m.version} · ~{m.token_estimate.toLocaleString()} Tokens ({m.included_docs.length} docs)
                                  </option>
                                ))}
                              </select>
                              <span className="nx-mono rounded-md bg-violet-500/15 px-2 py-1 text-[10px] text-violet-300">
                                sha256:{activeManifest.sha256.slice(0, 12)}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => void handleCopyText(activeManifest.bundle_content, `上下文清单 v${activeManifest.version}`)}
                              className="nx-surface-elevated flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-violet-300 hover:border-violet-500/50"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              <span>{zh ? '一键复制跨平台上下文' : 'Copy Bundle'}</span>
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-1.5 text-[11px] text-[var(--nx-text-muted)]">
                            <span>{zh ? '包含文档：' : 'Docs:'}</span>
                            {activeManifest.included_docs.map((d) => (
                              <span key={d} className="nx-mono rounded bg-[var(--nx-surface-elevated)] px-1.5 py-0.5 text-[var(--nx-text-secondary)]">
                                {d}
                              </span>
                            ))}
                            <span className="ml-2">
                              {zh ? '授权范围：' : 'Auth:'}{' '}
                              <strong className="text-emerald-400">
                                {activeManifest.authorized_agents.includes('*')
                                  ? zh
                                    ? '全部 Agent (*)'
                                    : 'All (*)'
                                  : `${activeManifest.authorized_agents.length} Agent(s)`}
                              </strong>
                            </span>
                          </div>

                          <pre className="nx-mono max-h-64 overflow-auto rounded-xl bg-black/30 p-3.5 text-[11px] leading-relaxed text-[var(--nx-text-secondary)] whitespace-pre-wrap">
                            {activeManifest.bundle_content}
                          </pre>
                        </>
                      ) : (
                        <div className="py-10 text-center text-xs text-[var(--nx-text-muted)]">
                          {zh
                            ? '尚未生成版本化上下文包。在左侧勾选文档后点击「生成上下文清单」，即可供多 Agent 自动注入或一键复制给网页端 AI。'
                            : 'Build your first Context Manifest on the left to share project memory across agents.'}
                        </div>
                      )}
                    </div>

                    {/* Quick Dispatch Task with Workspace Context */}
                    <form onSubmit={handleDispatchWithContext} className="nx-card rounded-2xl p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--nx-text)]">
                          <Send className="h-3.5 w-3.5 text-cyan-400" />
                          <span>
                            {zh
                              ? `携带当前工作空间上下文派发 Agent 任务${activeManifest ? ` (自动绑定 v${activeManifest.version})` : ''}`
                              : 'Dispatch Agent Task with Workspace Context'}
                          </span>
                        </div>
                        {onNavigate && (
                          <button
                            type="button"
                            onClick={() => onNavigate('agents')}
                            className="text-[11px] text-violet-400 hover:underline"
                          >
                            {zh ? '前往智能体中心 →' : 'Go to Agents →'}
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                        <select
                          value={dispatchAgentId}
                          onChange={(e) => setDispatchAgentId(e.target.value)}
                          className="nx-surface-elevated rounded-xl px-3 py-2 text-xs text-[var(--nx-text)] outline-none sm:col-span-4"
                        >
                          {agents.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({a.status})
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={dispatchTitle}
                          onChange={(e) => setDispatchTitle(e.target.value)}
                          placeholder={zh ? '任务标题（如：审查模块边界与安全配置）' : 'Task title'}
                          className="nx-surface-elevated rounded-xl px-3 py-2 text-xs text-[var(--nx-text)] outline-none sm:col-span-8"
                        />
                      </div>

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={dispatchGoal}
                          onChange={(e) => setDispatchGoal(e.target.value)}
                          placeholder={zh ? '输入具体任务目标，运行时将通过 stdin 自动注入受权上下文清单...' : 'Task goal...'}
                          className="nx-surface-elevated flex-1 rounded-xl px-3 py-2 text-xs text-[var(--nx-text)] outline-none"
                        />
                        <button
                          type="submit"
                          className="shrink-0 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white hover:bg-violet-500"
                        >
                          {zh ? '派发任务' : 'Dispatch'}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}

              {/* TAB 3: Directory Files & TASKS.md Progress */}
              {activeTab === 'files' && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="nx-card rounded-2xl p-5 lg:col-span-5 space-y-4">
                    <h3 className="text-sm font-semibold text-[var(--nx-text)]">
                      {zh ? '开发进度解析 (源自 TASKS.md)' : 'Development Progress (from TASKS.md)'}
                    </h3>
                    <div className="flex items-end justify-between">
                      <div>
                        <div className="nx-mono text-3xl font-bold text-violet-300">
                          {activeWorkspace.progress.percent}%
                        </div>
                        <div className="mt-1 text-xs text-[var(--nx-text-muted)]">
                          {zh
                            ? `已完成 ${activeWorkspace.progress.completed_items} 项 · 待完成 ${activeWorkspace.progress.pending_items} 项`
                            : `${activeWorkspace.progress.completed_items} done · ${activeWorkspace.progress.pending_items} pending`}
                        </div>
                      </div>
                      <CheckCircle2 className="h-8 w-8 text-emerald-400/80" />
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--nx-surface-elevated)]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-violet-500 via-indigo-500 to-emerald-400"
                        style={{ width: `${Math.min(100, activeWorkspace.progress.percent)}%` }}
                      />
                    </div>
                    <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/8 p-3 text-[11px] text-emerald-300">
                      {zh
                        ? '隐私隔离说明：目录扫描已自动排除 .env*、私钥 (*.pem / *.key)、凭据文件与 node_modules，绝不读取或上传项目敏感密钥。'
                        : 'Privacy boundary: .env*, private keys, credentials, and node_modules are strictly excluded.'}
                    </div>
                  </div>

                  <div className="nx-card rounded-2xl p-5 lg:col-span-7">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[var(--nx-text)]">
                        {zh ? '项目顶层目录结构（只读快照）' : 'Top-Level Project Entries (Read-Only)'}
                      </h3>
                      <span className="nx-mono text-[11px] text-[var(--nx-text-muted)]">{topFiles.length} entries</span>
                    </div>
                    <div className="grid max-h-80 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                      {topFiles.map((f) => (
                        <div
                          key={f.name}
                          className="nx-surface-elevated flex items-center justify-between rounded-xl px-3 py-2 text-xs"
                        >
                          <span className="nx-mono flex items-center gap-2 truncate text-[var(--nx-text)]">
                            <span className={f.kind === 'directory' ? 'text-violet-400' : 'text-cyan-400'}>
                              {f.kind === 'directory' ? '📁' : '📄'}
                            </span>
                            <span className="truncate">{f.name}</span>
                          </span>
                          <span className="nx-mono text-[10px] text-[var(--nx-text-muted)]">
                            {f.kind === 'directory' ? 'DIR' : formatBytes(f.size_bytes)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: Linked Agent Tasks */}
              {activeTab === 'tasks' && (
                <div className="nx-card rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[var(--nx-text)]">
                      {zh ? '该工作空间的 Agent 协作记录' : 'Workspace Agent Tasks'}
                    </h3>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('agents')}
                        className="nx-surface-elevated rounded-xl px-3 py-1.5 text-xs text-violet-300"
                      >
                        {zh ? '在智能体中心查看终端与审批' : 'Open in Agents Center'}
                      </button>
                    )}
                  </div>
                  {wsTasks.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--nx-text-muted)]">
                      {zh
                        ? '当前工作空间下暂无 Agent 任务。可在「多 Agent 上下文清单」标签页直接带上下文派发任务。'
                        : 'No agent tasks linked to this workspace yet.'}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {wsTasks.map((t) => (
                        <div
                          key={t.id}
                          className="nx-surface-elevated flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-[var(--nx-text)]">{t.title}</span>
                              {t.context_manifest_id && (
                                <span className="nx-mono rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] text-violet-300">
                                  Context Bound
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--nx-text-muted)] line-clamp-1">{t.goal}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="nx-mono text-[10px] text-[var(--nx-text-muted)]">
                              digest:{t.operation_digest.slice(0, 10)}
                            </span>
                            <span
                              className={`rounded-lg px-2 py-0.5 text-[11px] font-medium ${
                                t.status === 'succeeded'
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : t.status === 'failed'
                                    ? 'bg-rose-500/15 text-rose-400'
                                    : t.status === 'awaiting_approval'
                                      ? 'bg-amber-500/15 text-amber-300'
                                      : 'bg-indigo-500/15 text-indigo-300'
                              }`}
                            >
                              {t.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
