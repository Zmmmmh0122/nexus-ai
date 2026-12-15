import React, { useCallback, useEffect, useState } from 'react';
import {
  Chrome,
  Copy,
  History,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Star,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  Locale,
  PromptCategory,
  PromptRecord,
  PromptVersionRecord,
} from '@nexus-ai/contracts';
import { getNexusApi } from '../lib/api';

interface PromptsViewProps {
  locale: Locale;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const CATEGORIES: Array<{ id: string; zh: string; en: string }> = [
  { id: 'all', zh: '全部', en: 'All' },
  { id: 'coding', zh: '编程', en: 'Coding' },
  { id: 'research', zh: '研究', en: 'Research' },
  { id: 'learning', zh: '学习', en: 'Learning' },
  { id: 'analysis', zh: '分析', en: 'Analysis' },
  { id: 'writing', zh: '写作', en: 'Writing' },
  { id: 'custom', zh: '自定义', en: 'Custom' },
];

export const PromptsView: React.FC<PromptsViewProps> = ({ locale, onToast }) => {
  const api = getNexusApi();
  const [prompts, setPrompts] = useState<PromptRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [versions, setVersions] = useState<PromptVersionRecord[]>([]);
  const [showVersions, setShowVersions] = useState(false);

  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');

  // Workbench editing state
  const [editContent, setEditContent] = useState('');
  const [editNote, setEditNote] = useState('');
  const [targetFamily, setTargetFamily] = useState<'general' | 'claude' | 'gpt' | 'gemini' | 'reasoning'>('general');
  const [varValues, setVarValues] = useState<Record<string, string>>({});
  const [renderedPreview, setRenderedPreview] = useState<string>('');

  // Optimizer preview
  const [optResult, setOptResult] = useState<{ optimized: string; improvements: string[] } | null>(null);

  // Create Prompt Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<PromptCategory>('coding');
  const [newShortcut, setNewShortcut] = useState('/custom');
  const [newContent, setNewContent] = useState('请分析以下内容：\n{{input}}');

  const loadPrompts = useCallback(async () => {
    try {
      const res = await api.listPrompts({ category, q: search });
      setPrompts(res.items);
      if (!selectedId && res.items[0]) {
        setSelectedId(res.items[0].id);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load prompts', 'error');
    }
  }, [api, category, search, selectedId, onToast]);

  useEffect(() => {
    void loadPrompts();
  }, [loadPrompts]);

  const selected = prompts.find((p) => p.id === selectedId) ?? null;

  useEffect(() => {
    if (!selected) return;
    setEditContent(selected.content);
    setTargetFamily(selected.target_model_family);
    setOptResult(null);
    setRenderedPreview('');
    const nextVars: Record<string, string> = {};
    for (const v of selected.variables) nextVars[v] = '';
    setVarValues(nextVars);
    void api.listPromptVersions(selected.id).then((res) => setVersions(res.items));
  }, [api, selected?.id, selected?.latest_version]);

  const handleSaveRevision = async () => {
    if (!selected) return;
    try {
      const updated = await api.updatePrompt(selected.id, {
        content: editContent,
        target_model_family: targetFamily,
        change_note: editNote.trim() || undefined,
      });
      setEditNote('');
      onToast(`已保存为只追加修订 v${updated.latest_version}`, 'success');
      await loadPrompts();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const handleToggleFavorite = async (p: PromptRecord) => {
    await api.updatePrompt(p.id, { is_favorite: !p.is_favorite });
    await loadPrompts();
  };

  const handleToggleShareExtension = async (p: PromptRecord) => {
    const updated = await api.updatePrompt(p.id, { shared_with_extension: !p.shared_with_extension });
    onToast(
      updated.shared_with_extension ? '已开启浏览器扩展共享' : '已取消扩展共享（扩展将无法读取此模板）',
      'info',
    );
    await loadPrompts();
  };

  const handleOptimizeLocal = async () => {
    try {
      const res = await api.optimizePrompt(editContent, targetFamily);
      setOptResult({ optimized: res.optimized, improvements: res.improvements });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Optimize failed', 'error');
    }
  };

  const handleRenderAndCopy = async () => {
    if (!selected) return;
    try {
      const res = await api.renderPrompt(selected.id, varValues);
      setRenderedPreview(res.rendered);
      await navigator.clipboard.writeText(res.rendered);
      onToast('已渲染变量并复制到剪贴板（敏感变量不落库）', 'success');
      await loadPrompts();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Render failed', 'error');
    }
  };

  const handleRestoreVersion = async (v: PromptVersionRecord) => {
    if (!selected) return;
    const updated = await api.updatePrompt(selected.id, {
      content: v.content,
      change_note: `从 v${v.version} 恢复`,
    });
    onToast(`已从 v${v.version} 恢复并创建新修订 v${updated.latest_version}`, 'success');
    setShowVersions(false);
    await loadPrompts();
  };

  const handleCreatePrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.createPrompt({
        title: newTitle.trim(),
        category: newCategory,
        tags: [newCategory],
        shortcut: newShortcut.trim() || null,
        is_favorite: false,
        shared_with_extension: true,
        target_model_family: 'general',
        content: newContent,
      });
      setCreateOpen(false);
      setNewTitle('');
      setSelectedId(created.id);
      onToast('提示词模板已创建', 'success');
      await loadPrompts();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Create failed', 'error');
    }
  };

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">
            {locale === 'zh-CN' ? '提示词中心' : 'Prompt Engineering Center'}
          </h1>
          <p className="mt-1 text-xs text-[var(--nx-text-secondary)]">
            {locale === 'zh-CN'
              ? '五大场景模板 · 只追加版本历史 · 本地零外发优化与模型适配 · Chrome/Edge 扩展实时共享'
              : 'Scenario Templates · Append-Only Revisions · Local Optimizer · Browser Extension Sync'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-indigo-500/25 hover:bg-indigo-400"
        >
          <Plus className="h-3.5 w-3.5" />
          {locale === 'zh-CN' ? '新建提示词模板' : 'New Template'}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left List */}
        <div className="space-y-3 lg:col-span-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[var(--nx-text-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索标题 / 快捷键 (/review)..."
              className="nx-card w-full rounded-xl py-2 pr-3 pl-9 text-xs text-[var(--nx-text)] outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex flex-wrap gap-1">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                  category === c.id
                    ? 'bg-indigo-500 text-white'
                    : 'nx-surface-elevated text-[var(--nx-text-secondary)]'
                }`}
              >
                {locale === 'zh-CN' ? c.zh : c.en}
              </button>
            ))}
          </div>

          <div className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
            {prompts.map((p) => {
              const active = p.id === selectedId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={`flex w-full flex-col rounded-2xl border p-3.5 text-left transition-all ${
                    active
                      ? 'border-indigo-500/50 bg-indigo-500/12'
                      : 'border-[var(--nx-border)] bg-[var(--nx-surface)] hover:border-[var(--nx-border-strong)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--nx-text)]">{p.title}</span>
                    <Star
                      className={`h-3.5 w-3.5 shrink-0 ${
                        p.is_favorite ? 'fill-amber-400 text-amber-400' : 'text-[var(--nx-text-muted)]'
                      }`}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                    {p.shortcut && (
                      <span className="nx-mono rounded bg-indigo-500/15 px-1.5 py-0.5 text-indigo-400">
                        {p.shortcut}
                      </span>
                    )}
                    <span className="nx-mono rounded bg-[var(--nx-surface-elevated)] px-1.5 py-0.5 text-[var(--nx-text-muted)]">
                      v{p.latest_version}
                    </span>
                    {p.shared_with_extension && (
                      <span className="rounded bg-emerald-500/12 px-1.5 py-0.5 text-emerald-400">扩展已共享</span>
                    )}
                    <span className="ml-auto text-[var(--nx-text-muted)]">{p.usage_count} 次调用</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Workbench */}
        <div className="space-y-4 lg:col-span-8">
          {!selected ? (
            <div className="nx-card flex h-80 items-center justify-center rounded-2xl text-xs text-[var(--nx-text-muted)]">
              选择左侧提示词模板进行编辑、变量渲染或版本对比
            </div>
          ) : (
            <>
              {/* Editor Card */}
              <div className="nx-card space-y-4 rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-[var(--nx-text)]">{selected.title}</h2>
                      <span className="nx-mono rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] text-indigo-400">
                        v{selected.latest_version}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--nx-text-muted)]">
                      声明变量：{selected.variables.length > 0 ? selected.variables.map((v) => `{{${v}}}`).join(', ') : '无变量'}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleFavorite(selected)}
                      className="nx-surface-elevated rounded-xl p-2 text-xs"
                      title="收藏"
                    >
                      <Star className={`h-3.5 w-3.5 ${selected.is_favorite ? 'fill-amber-400 text-amber-400' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleShareExtension(selected)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium ${
                        selected.shared_with_extension
                          ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-400'
                          : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-text-muted)]'
                      }`}
                    >
                      <Chrome className="h-3.5 w-3.5" />
                      {selected.shared_with_extension ? '扩展可见' : '仅桌面端'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowVersions((v) => !v)}
                      className="nx-surface-elevated inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--nx-text)]"
                    >
                      <History className="h-3.5 w-3.5 text-indigo-400" />
                      历史 ({versions.length})
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void api.deletePrompt(selected.id).then(() => {
                          setSelectedId(null);
                          void loadPrompts();
                        })
                      }
                      className="rounded-xl p-2 text-rose-400 hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Version History Drawer */}
                {showVersions && (
                  <div className="nx-surface-elevated space-y-2 rounded-xl p-3">
                    <div className="text-xs font-semibold text-[var(--nx-text)]">只追加版本修订记录</div>
                    {versions.map((v) => (
                      <div key={v.id} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--nx-bg)] px-3 py-2 text-xs">
                        <div>
                          <span className="nx-mono font-semibold text-indigo-400">v{v.version}</span>
                          <span className="ml-2 text-[var(--nx-text-secondary)]">{v.change_note ?? '修订'}</span>
                          <span className="nx-mono ml-2 text-[10px] text-[var(--nx-text-muted)]">
                            {new Date(v.created_at).toLocaleString()}
                          </span>
                        </div>
                        {v.version !== selected.latest_version && (
                          <button
                            type="button"
                            onClick={() => void handleRestoreVersion(v)}
                            className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-2 py-1 text-[11px] text-indigo-400 hover:bg-indigo-500/25"
                          >
                            <RotateCcw className="h-3 w-3" />
                            恢复为新版
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Model Adaptation + Local Optimizer Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-[var(--nx-text-secondary)]">目标模型适配风格：</span>
                    <select
                      value={targetFamily}
                      onChange={(e) => setTargetFamily(e.target.value as typeof targetFamily)}
                      className="nx-surface-elevated rounded-xl px-2.5 py-1.5 text-[var(--nx-text)]"
                    >
                      <option value="general">通用 Markdown</option>
                      <option value="claude">Claude (XML 结构标签)</option>
                      <option value="reasoning">o3 / DeepSeek-R1 (精简推理契约)</option>
                      <option value="gpt">GPT-4.1 / GPT-4o</option>
                      <option value="gemini">Gemini 2.5</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleOptimizeLocal()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/30 bg-violet-500/12 px-3 py-1.5 text-xs font-medium text-violet-300 hover:bg-violet-500/20"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    本地规则优化（零外发）
                  </button>
                </div>

                {/* Optimizer Preview Diff */}
                {optResult && (
                  <div className="space-y-2 rounded-xl border border-violet-500/30 bg-violet-500/8 p-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-violet-300">本地优化建议预览</span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditContent(optResult.optimized);
                            setOptResult(null);
                          }}
                          className="rounded-lg bg-violet-500 px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          采纳到编辑器
                        </button>
                        <button type="button" onClick={() => setOptResult(null)} className="text-[var(--nx-text-muted)]">
                          关闭
                        </button>
                      </div>
                    </div>
                    <ul className="list-disc pl-4 text-[11px] text-[var(--nx-text-secondary)]">
                      {optResult.improvements.map((imp) => (
                        <li key={imp}>{imp}</li>
                      ))}
                    </ul>
                    <pre className="nx-mono max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-black/30 p-2.5 text-[11px] text-slate-200">
                      {optResult.optimized}
                    </pre>
                  </div>
                )}

                <textarea
                  rows={9}
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  className="nx-surface-elevated nx-mono w-full rounded-xl p-3.5 text-xs leading-relaxed text-[var(--nx-text)] outline-none focus:border-indigo-500"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    placeholder="修订说明（例如：补充安全检查项）"
                    className="nx-surface-elevated flex-1 rounded-xl px-3 py-1.5 text-xs text-[var(--nx-text)]"
                  />
                  <button
                    type="button"
                    disabled={editContent === selected.content && targetFamily === selected.target_model_family}
                    onClick={() => void handleSaveRevision()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-40"
                  >
                    <Save className="h-3.5 w-3.5" />
                    保存新版本
                  </button>
                </div>
              </div>

              {/* Safe Variable Rendering Playground */}
              <div className="nx-card space-y-3 rounded-2xl p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--nx-text)]">
                    <Sparkles className="h-4 w-4 text-cyan-400" />
                    <span>变量填充与预览（隐私保护：填入内容不落库）</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRenderAndCopy()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-400"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    渲染并复制
                  </button>
                </div>

                {selected.variables.length > 0 && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {selected.variables.map((v) => (
                      <div key={v} className="text-xs">
                        <label className="nx-mono text-[11px] text-indigo-400">{`{{${v}}}`}</label>
                        <input
                          value={varValues[v] ?? ''}
                          onChange={(e) => setVarValues((prev) => ({ ...prev, [v]: e.target.value }))}
                          placeholder={`输入 ${v}...`}
                          className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-1.5 text-[var(--nx-text)]"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {renderedPreview && (
                  <pre className="nx-mono max-h-48 overflow-y-auto whitespace-pre-wrap rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-[11px] text-[var(--nx-text)]">
                    {renderedPreview}
                  </pre>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* MODAL: New Prompt */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form onSubmit={(e) => void handleCreatePrompt(e)} className="nx-card w-full max-w-lg space-y-4 rounded-3xl p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--nx-text)]">新建提示词模板</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-[var(--nx-text-muted)]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[var(--nx-text-secondary)]">模板标题</label>
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  required
                  className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">场景分类</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as PromptCategory)}
                    className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  >
                    <option value="coding">编程 (Coding)</option>
                    <option value="research">研究 (Research)</option>
                    <option value="learning">学习 (Learning)</option>
                    <option value="analysis">分析 (Analysis)</option>
                    <option value="writing">写作 (Writing)</option>
                    <option value="custom">自定义 (Custom)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">快捷指令</label>
                  <input
                    value={newShortcut}
                    onChange={(e) => setNewShortcut(e.target.value)}
                    placeholder="/sql"
                    className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[var(--nx-text-secondary)]">模板内容（用 {'{{变量名}}'} 声明占位符）</label>
                <textarea
                  rows={6}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  required
                  className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl p-3 text-[var(--nx-text)]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="nx-surface-elevated rounded-xl px-4 py-2 text-xs">
                取消
              </button>
              <button type="submit" className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white">
                创建模板
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
