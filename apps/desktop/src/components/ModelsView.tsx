import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Columns3,
  Cpu,
  Edit3,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Locale,
  ModelCatalogRecord,
  ModelCategory,
  ModelTaskScenario,
} from '@nexus-ai/contracts';
import { getNexusApi } from '../lib/api';

interface ModelsViewProps {
  locale: Locale;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

type TabId = 'catalog' | 'compare' | 'recommend';

const SCENARIOS: Array<{ id: ModelTaskScenario; zh: string; en: string }> = [
  { id: 'coding', zh: '代码开发', en: 'Coding' },
  { id: 'architecture', zh: '架构设计', en: 'Architecture' },
  { id: 'reasoning', zh: '深度推理', en: 'Reasoning' },
  { id: 'research', zh: '长文调研', en: 'Research' },
  { id: 'writing', zh: '文档写作', en: 'Writing' },
  { id: 'fast_qa', zh: '高频快问', en: 'Fast Q&A' },
  { id: 'multimodal', zh: '多模态视觉', en: 'Multimodal' },
];

export const ModelsView: React.FC<ModelsViewProps> = ({ locale, onToast }) => {
  const api = getNexusApi();
  const [tab, setTab] = useState<TabId>('catalog');
  const [models, setModels] = useState<ModelCatalogRecord[]>([]);
  const [bindings, setBindings] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [compareIds, setCompareIds] = useState<string[]>([
    'mdl_gpt_6_3_astra',
    'mdl_gemini_4_carbon',
    'mdl_claude_opus_5_5',
  ]);

  // Recommendation state
  const [recScenario, setRecScenario] = useState<ModelTaskScenario>('coding');
  const [recMaxPrice, setRecMaxPrice] = useState<string>('');
  const [recommendations, setRecommendations] = useState<Array<{ model: ModelCatalogRecord; reason: string }>>([]);

  // Add / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | undefined>(undefined);
  const [mProvider, setMProvider] = useState('openai-compatible');
  const [mModelId, setMModelId] = useState('');
  const [mName, setMName] = useState('');
  const [mCategory, setMCategory] = useState<ModelCategory>('coding');
  const [mCtx, setMCtx] = useState('128000');
  const [mMaxOut, setMMaxOut] = useState('16384');
  const [mInPrice, setMInPrice] = useState('1.0');
  const [mOutPrice, setMOutPrice] = useState('4.0');
  const [mCachePrice, setMCachePrice] = useState('0.25');
  const [mVision, setMVision] = useState(false);
  const [mTools, setMTools] = useState(true);
  const [mReasoning, setMReasoning] = useState(false);
  const [mNotes, setMNotes] = useState('');

  const loadModels = useCallback(async () => {
    try {
      const res = await api.listModels();
      setModels(res.items);
      setBindings(res.bindings);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load models', 'error');
    }
  }, [api, onToast]);

  const loadRecommendations = useCallback(async () => {
    try {
      const maxVal = recMaxPrice.trim() ? Number(recMaxPrice) : undefined;
      const res = await api.recommendModels(recScenario, maxVal);
      setRecommendations(res.items);
    } catch {
      // ignore
    }
  }, [api, recScenario, recMaxPrice]);

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  useEffect(() => {
    void loadRecommendations();
  }, [loadRecommendations]);

  const openEditModal = (m?: ModelCatalogRecord) => {
    if (m) {
      setEditId(m.id);
      setMProvider(m.provider);
      setMModelId(m.model_id);
      setMName(m.display_name);
      setMCategory(m.category);
      setMCtx(String(m.context_window));
      setMMaxOut(String(m.max_output_tokens));
      setMInPrice(String(m.input_per_1m));
      setMOutPrice(String(m.output_per_1m));
      setMCachePrice(m.cache_read_per_1m !== null ? String(m.cache_read_per_1m) : '');
      setMVision(m.supports_vision);
      setMTools(m.supports_tools);
      setMReasoning(m.supports_reasoning);
      setMNotes(m.notes ?? '');
    } else {
      setEditId(undefined);
      setMProvider('openai-compatible');
      setMModelId('');
      setMName('');
      setMCategory('coding');
      setMCtx('128000');
      setMMaxOut('16384');
      setMInPrice('1.0');
      setMOutPrice('4.0');
      setMCachePrice('');
      setMVision(false);
      setMTools(true);
      setMReasoning(false);
      setMNotes('');
    }
    setModalOpen(true);
  };

  const handleSaveModel = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.upsertModel({
        id: editId,
        provider: mProvider.trim(),
        model_id: mModelId.trim(),
        display_name: mName.trim(),
        category: mCategory,
        context_window: Number(mCtx) || 128000,
        max_output_tokens: Number(mMaxOut) || 16384,
        supports_vision: mVision,
        supports_tools: mTools,
        supports_reasoning: mReasoning,
        input_per_1m: Number(mInPrice) || 0,
        output_per_1m: Number(mOutPrice) || 0,
        cache_read_per_1m: mCachePrice.trim() ? Number(mCachePrice) : null,
        currency: 'USD',
        recommended_scenarios: [mCategory === 'reasoning' ? 'reasoning' : 'coding'],
        notes: mNotes.trim() || null,
      });
      onToast('模型与价格版本已保存（同步更新用量估算单价）', 'success');
      setModalOpen(false);
      await loadModels();
      await loadRecommendations();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) {
        onToast('最多同时对比 4 个模型', 'info');
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleBindModel = async (scenario: ModelTaskScenario, modelId: string) => {
    try {
      const res = await api.setModelBinding(scenario, modelId);
      setBindings(res.bindings);
      onToast('已保存任务场景模型偏好（仅作为默认建议，不自动切号扣费）', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Bind failed', 'error');
    }
  };

  const filteredModels = models.filter((m) => {
    if (providerFilter !== 'all' && m.provider !== providerFilter) return false;
    if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        m.display_name.toLowerCase().includes(q) ||
        m.model_id.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const comparedModels = models.filter((m) => compareIds.includes(m.id));

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">
            {locale === 'zh-CN' ? '模型管理中心' : 'Model Intelligence Center'}
          </h1>
          <p className="mt-1 text-xs text-[var(--nx-text-secondary)]">
            {locale === 'zh-CN'
              ? '跨平台模型目录 · 价格版本与估算联动 · 多模型横向对比 · 透明场景推荐'
              : 'Cross-Provider Catalog · Versioned Pricing · Side-by-Side Comparison · Advisory Recommendations'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => openEditModal()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-indigo-500/25 hover:bg-indigo-400"
        >
          <Plus className="h-3.5 w-3.5" />
          {locale === 'zh-CN' ? '添加自定义模型' : 'Add Custom Model'}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[var(--nx-border)] pb-3">
        {(
          [
            { id: 'catalog', zh: `模型目录 (${models.length})`, en: `Catalog (${models.length})`, icon: Cpu },
            { id: 'compare', zh: `横向对比 (${comparedModels.length})`, en: `Compare (${comparedModels.length})`, icon: Columns3 },
            { id: 'recommend', zh: '场景推荐与任务绑定', en: 'Advisory & Bindings', icon: Sparkles },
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

      {/* TAB 1: MODEL CATALOG */}
      {tab === 'catalog' && (
        <div className="space-y-4">
          {/* Company Separation Filter Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'all', label: '全部厂商', dot: 'bg-violet-400' },
              { id: 'openai', label: 'OpenAI (GPT-6 系列)', dot: 'bg-emerald-400' },
              { id: 'google', label: 'Google (Gemini 4 系列)', dot: 'bg-sky-400' },
              { id: 'anthropic', label: 'Anthropic (Claude 5.5 系列)', dot: 'bg-amber-400' },
              { id: 'deepseek', label: 'DeepSeek (V4 系列)', dot: 'bg-purple-400' },
            ].map((co) => (
              <button
                key={co.id}
                type="button"
                onClick={() => setProviderFilter(co.id)}
                className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
                  providerFilter === co.id
                    ? 'bg-violet-600 text-white shadow-sm shadow-violet-600/30'
                    : 'nx-card text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${co.dot}`} />
                {co.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[var(--nx-text-muted)]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={locale === 'zh-CN' ? '搜索模型名称 / ID / 供应商...' : 'Search models...'}
                className="nx-card w-full rounded-xl py-2 pr-3 pl-9 text-xs text-[var(--nx-text)] outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all', label: '全部' },
                { id: 'flagship', label: '旗舰' },
                { id: 'coding', label: '编码' },
                { id: 'reasoning', label: '推理' },
                { id: 'multimodal', label: '多模态' },
                { id: 'fast', label: '极速' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                    categoryFilter === cat.id
                      ? 'bg-indigo-500 text-white'
                      : 'nx-surface-elevated text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredModels.map((m) => {
              const inCompare = compareIds.includes(m.id);
              return (
                <div key={m.id} className="nx-card flex flex-col justify-between rounded-2xl p-5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--nx-text)]">{m.display_name}</span>
                          {m.provider_connected && (
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-400">
                              已连接
                            </span>
                          )}
                        </div>
                        <div className="nx-mono mt-0.5 text-[11px] text-[var(--nx-text-muted)]">
                          {m.provider} / {m.model_id}
                        </div>
                      </div>
                      <span className="rounded-md bg-indigo-500/12 px-2 py-0.5 text-[10px] font-medium capitalize text-indigo-400">
                        {m.category}
                      </span>
                    </div>

                    {m.notes && <p className="mt-2.5 text-xs text-[var(--nx-text-secondary)]">{m.notes}</p>}

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <span className="nx-mono rounded bg-[var(--nx-surface-elevated)] px-2 py-0.5 text-[10px] text-[var(--nx-text-secondary)]">
                        CTX {(m.context_window / 1000).toFixed(0)}K
                      </span>
                      {m.supports_reasoning && (
                        <span className="rounded bg-amber-500/12 px-2 py-0.5 text-[10px] text-amber-400">Reasoning</span>
                      )}
                      {m.supports_vision && (
                        <span className="rounded bg-cyan-500/12 px-2 py-0.5 text-[10px] text-cyan-400">Vision</span>
                      )}
                      {m.supports_tools && (
                        <span className="rounded bg-emerald-500/12 px-2 py-0.5 text-[10px] text-emerald-400">Tools</span>
                      )}
                    </div>

                    <div className="nx-surface-elevated mt-3.5 grid grid-cols-3 gap-2 rounded-xl p-2.5 text-center">
                      <div>
                        <div className="text-[10px] text-[var(--nx-text-muted)]">Input / 1M</div>
                        <div className="nx-mono text-xs font-semibold text-[var(--nx-text)]">${m.input_per_1m}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--nx-text-muted)]">Output / 1M</div>
                        <div className="nx-mono text-xs font-semibold text-[var(--nx-text)]">${m.output_per_1m}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--nx-text-muted)]">历史调用</div>
                        <div className="nx-mono text-xs font-semibold text-indigo-400">{m.historical_requests}</div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-[var(--nx-border)] pt-3">
                    <button
                      type="button"
                      onClick={() => toggleCompare(m.id)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium ${
                        inCompare
                          ? 'bg-indigo-500 text-white'
                          : 'bg-[var(--nx-surface-elevated)] text-[var(--nx-text-secondary)]'
                      }`}
                    >
                      {inCompare && <Check className="h-3 w-3" />}
                      {inCompare ? '已在对比栏' : '加入对比'}
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(m)}
                        className="rounded-lg p-1.5 text-[var(--nx-text-secondary)] hover:bg-[var(--nx-surface-elevated)] hover:text-[var(--nx-text)]"
                        title="编辑价格与参数"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      {m.is_custom && (
                        <button
                          type="button"
                          onClick={() => void api.deleteModel(m.id).then(() => loadModels())}
                          className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: SIDE-BY-SIDE COMPARISON */}
      {tab === 'compare' && (
        <div className="nx-card overflow-x-auto rounded-2xl p-5">
          {comparedModels.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--nx-text-muted)]">
              请先在「模型目录」中勾选 2–4 个模型加入横向对比。
            </div>
          ) : (
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--nx-border)]">
                  <th className="pb-3 text-[var(--nx-text-muted)]">对比维度</th>
                  {comparedModels.map((m) => (
                    <th key={m.id} className="pb-3">
                      <div className="text-sm font-semibold text-[var(--nx-text)]">{m.display_name}</div>
                      <div className="nx-mono text-[10px] font-normal text-[var(--nx-text-muted)]">
                        {m.provider} / {m.model_id}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--nx-border)]">
                <tr>
                  <td className="py-3 text-[var(--nx-text-secondary)]">上下文窗口 (Context)</td>
                  {comparedModels.map((m) => (
                    <td key={m.id} className="nx-mono py-3 font-semibold text-[var(--nx-text)]">
                      {m.context_window.toLocaleString()} tokens
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 text-[var(--nx-text-secondary)]">最大输出 (Max Output)</td>
                  {comparedModels.map((m) => (
                    <td key={m.id} className="nx-mono py-3 text-[var(--nx-text)]">
                      {m.max_output_tokens.toLocaleString()} tokens
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 text-[var(--nx-text-secondary)]">Input 单价 / 1M</td>
                  {comparedModels.map((m) => (
                    <td key={m.id} className="nx-mono py-3 text-emerald-400">
                      ${m.input_per_1m.toFixed(2)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 text-[var(--nx-text-secondary)]">Output 单价 / 1M</td>
                  {comparedModels.map((m) => (
                    <td key={m.id} className="nx-mono py-3 text-amber-400">
                      ${m.output_per_1m.toFixed(2)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 text-[var(--nx-text-secondary)]">Cache Read 单价 / 1M</td>
                  {comparedModels.map((m) => (
                    <td key={m.id} className="nx-mono py-3 text-[var(--nx-text-secondary)]">
                      {m.cache_read_per_1m !== null ? `$${m.cache_read_per_1m}` : '—'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 text-[var(--nx-text-secondary)]">核心能力支持</td>
                  {comparedModels.map((m) => (
                    <td key={m.id} className="py-3 text-[var(--nx-text)]">
                      {[
                        m.supports_reasoning ? '推理' : null,
                        m.supports_vision ? '视觉' : null,
                        m.supports_tools ? '工具调用' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '基础文本'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 text-[var(--nx-text-secondary)]">本机历史实测消耗</td>
                  {comparedModels.map((m) => (
                    <td key={m.id} className="nx-mono py-3 text-indigo-400">
                      {m.historical_requests} 次 ({m.historical_tokens.toLocaleString()} tok)
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB 3: ADVISORY RECOMMENDATIONS & TASK BINDINGS */}
      {tab === 'recommend' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="nx-card space-y-4 rounded-2xl p-5 lg:col-span-5">
            <h3 className="text-sm font-semibold text-[var(--nx-text)]">各任务场景首选模型绑定</h3>
            <p className="text-xs text-[var(--nx-text-muted)]">
              为不同工作流预设推荐模型。遵循安全原则：此处仅作为任务创建时的建议默认值，绝不未经授权自动切号或产生付费调用。
            </p>
            <div className="space-y-2.5">
              {SCENARIOS.map((sc) => (
                <div key={sc.id} className="nx-surface-elevated flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs">
                  <span className="font-medium text-[var(--nx-text)]">{locale === 'zh-CN' ? sc.zh : sc.en}</span>
                  <select
                    value={bindings[sc.id] ?? ''}
                    onChange={(e) => void handleBindModel(sc.id, e.target.value)}
                    className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-bg)] px-2.5 py-1 text-xs text-[var(--nx-text)]"
                  >
                    <option value="">未指定</option>
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name} (${m.input_per_1m}/1M)
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          <div className="nx-card space-y-4 rounded-2xl p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-[var(--nx-text)]">透明规则推荐引擎</h3>
              <div className="flex items-center gap-2 text-xs">
                <select
                  value={recScenario}
                  onChange={(e) => setRecScenario(e.target.value as ModelTaskScenario)}
                  className="nx-surface-elevated rounded-xl px-3 py-1.5 text-[var(--nx-text)]"
                >
                  {SCENARIOS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {locale === 'zh-CN' ? s.zh : s.en}
                    </option>
                  ))}
                </select>
                <input
                  value={recMaxPrice}
                  onChange={(e) => setRecMaxPrice(e.target.value)}
                  placeholder="预算上限 $/1M"
                  className="nx-surface-elevated nx-mono w-32 rounded-xl px-3 py-1.5 text-[var(--nx-text)]"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              {recommendations.map((rec, idx) => (
                <div key={rec.model.id} className="nx-surface-elevated flex items-center justify-between gap-3 rounded-xl p-3.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="nx-mono rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-bold text-indigo-300">
                        #{idx + 1}
                      </span>
                      <span className="text-xs font-semibold text-[var(--nx-text)]">{rec.model.display_name}</span>
                      <span className="nx-mono text-[10px] text-[var(--nx-text-muted)]">{rec.model.provider}</span>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--nx-text-secondary)]">{rec.reason}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleBindModel(recScenario, rec.model.id)}
                    className="shrink-0 rounded-lg bg-indigo-500/15 px-2.5 py-1.5 text-xs font-medium text-indigo-400 hover:bg-indigo-500/25"
                  >
                    设为首选
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Add / Edit Model */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form onSubmit={(e) => void handleSaveModel(e)} className="nx-card w-full max-w-md space-y-4 rounded-3xl p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--nx-text)]">
                {editId ? '编辑模型参数与单价' : '添加自定义模型'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-[var(--nx-text-muted)]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">供应商标识</label>
                  <input
                    value={mProvider}
                    onChange={(e) => setMProvider(e.target.value)}
                    required
                    className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">模型调用 ID</label>
                  <input
                    value={mModelId}
                    onChange={(e) => setMModelId(e.target.value)}
                    required
                    placeholder="qwen-max"
                    className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">显示名称</label>
                  <input
                    value={mName}
                    onChange={(e) => setMName(e.target.value)}
                    required
                    className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">分类</label>
                  <select
                    value={mCategory}
                    onChange={(e) => setMCategory(e.target.value as ModelCategory)}
                    className="nx-surface-elevated mt-1 w-full rounded-xl px-3 py-2 text-[var(--nx-text)]"
                  >
                    <option value="flagship">Flagship</option>
                    <option value="coding">Coding</option>
                    <option value="reasoning">Reasoning</option>
                    <option value="multimodal">Multimodal</option>
                    <option value="fast">Fast</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">Input $/1M</label>
                  <input
                    value={mInPrice}
                    onChange={(e) => setMInPrice(e.target.value)}
                    required
                    className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-2.5 py-2 text-[var(--nx-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">Output $/1M</label>
                  <input
                    value={mOutPrice}
                    onChange={(e) => setMOutPrice(e.target.value)}
                    required
                    className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-2.5 py-2 text-[var(--nx-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--nx-text-secondary)]">Cache $/1M</label>
                  <input
                    value={mCachePrice}
                    onChange={(e) => setMCachePrice(e.target.value)}
                    className="nx-surface-elevated nx-mono mt-1 w-full rounded-xl px-2.5 py-2 text-[var(--nx-text)]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-4 pt-1">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={mVision} onChange={(e) => setMVision(e.target.checked)} />
                  <span>Vision</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={mTools} onChange={(e) => setMTools(e.target.checked)} />
                  <span>Tools</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={mReasoning} onChange={(e) => setMReasoning(e.target.checked)} />
                  <span>Reasoning</span>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalOpen(false)} className="nx-surface-elevated rounded-xl px-4 py-2 text-xs">
                取消
              </button>
              <button type="submit" className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white">
                保存
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
