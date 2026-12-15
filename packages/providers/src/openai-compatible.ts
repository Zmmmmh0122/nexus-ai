import type { CreateQuotaSnapshotInput } from '@nexus-ai/contracts';
import type { AdapterContext, CollectResult, ProbeResult, ProviderAdapter } from './types.js';

function defaultBaseUrl(provider: AdapterContext['provider']): string {
  switch (provider) {
    case 'openai':
      return 'https://api.openai.com/v1';
    case 'deepseek':
      return 'https://api.deepseek.com/v1';
    case 'openrouter':
      return 'https://openrouter.ai/api/v1';
    default:
      return 'https://api.openai.com/v1';
  }
}

export const openAiCompatibleAdapter: ProviderAdapter = {
  id: 'openai-compatible',
  version: '1.0.0',

  async probe(ctx: AdapterContext): Promise<ProbeResult> {
    if (!ctx.apiKey) {
      return {
        status: 'needs_auth',
        capabilities: { usage: 'needs_auth', cost: 'needs_auth', quota: 'needs_auth', models: 'needs_auth' },
        detail: '尚未配置 API Key',
      };
    }

    const base = (ctx.endpointUrl || defaultBaseUrl(ctx.provider)).replace(/\/+$/, '');
    const probeUrl = ctx.provider === 'openrouter' ? `${base}/auth/key` : `${base}/models`;

    try {
      const res = await fetch(probeUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${ctx.apiKey}` },
        signal: AbortSignal.timeout(8000),
      });

      if (res.status === 401 || res.status === 403) {
        return {
          status: 'needs_auth',
          capabilities: { usage: 'needs_auth', cost: 'needs_auth', quota: 'needs_auth', models: 'needs_auth' },
          detail: `认证失败 (HTTP ${res.status})，请检查 API Key 权限`,
        };
      }
      if (!res.ok) {
        return {
          status: 'degraded',
          capabilities: { usage: 'unknown', cost: 'unknown', quota: 'unknown', models: 'unknown' },
          detail: `端点返回 HTTP ${res.status}`,
        };
      }

      const isOpenRouter = ctx.provider === 'openrouter';
      return {
        status: 'connected',
        capabilities: {
          usage: isOpenRouter ? 'available' : 'unsupported',
          cost: isOpenRouter ? 'available' : 'unsupported',
          quota: isOpenRouter ? 'available' : 'unsupported',
          models: 'available',
        },
        detail: isOpenRouter ? 'OpenRouter API Key 验证通过，支持真实额度同步' : '只读模型列表探测通过',
      };
    } catch (err) {
      return {
        status: 'degraded',
        capabilities: { usage: 'unknown', cost: 'unknown', quota: 'unknown', models: 'unknown' },
        detail: `网络连接失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },

  async collect(ctx: AdapterContext): Promise<CollectResult> {
    if (!ctx.apiKey) {
      return { usageFacts: [], quotas: [], detail: '缺少 API Key，无法同步' };
    }

    if (ctx.provider === 'openrouter') {
      const base = (ctx.endpointUrl || defaultBaseUrl('openrouter')).replace(/\/+$/, '');
      try {
        const res = await fetch(`${base}/auth/key`, {
          headers: { Authorization: `Bearer ${ctx.apiKey}` },
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          return { usageFacts: [], quotas: [], detail: `OpenRouter 返回 HTTP ${res.status}` };
        }
        const json = (await res.json()) as {
          data?: { label?: string; usage?: number; limit?: number | null; limit_remaining?: number | null };
        };
        const d = json.data;
        if (!d) return { usageFacts: [], quotas: [], detail: '响应缺少 data 字段' };

        const quotas: CreateQuotaSnapshotInput[] = [
          {
            account_id: ctx.accountId,
            provider: 'openrouter',
            quota_scope: d.label || 'OpenRouter API Key',
            window_id: 'key_credit',
            window_type: 'unknown',
            unit: 'USD',
            limit_value: d.limit ?? null,
            used_value: d.usage ?? null,
            remaining_value: d.limit_remaining ?? null,
            measurement: 'reported',
            source_label: 'OpenRouter /api/v1/auth/key',
          },
        ];
        return { usageFacts: [], quotas, detail: '已同步 OpenRouter 真实 Key 额度快照' };
      } catch (err) {
        return { usageFacts: [], quotas: [], detail: `同步失败：${err instanceof Error ? err.message : String(err)}` };
      }
    }

    return {
      usageFacts: [],
      quotas: [],
      detail: '该标准 API 密钥不支持直接拉取历史账单；可使用官方 JSON/CSV 导入或本地 CLI 采集。',
    };
  },
};

export const anthropicApiAdapter: ProviderAdapter = {
  id: 'anthropic:api',
  version: '1.0.0',

  async probe(ctx: AdapterContext): Promise<ProbeResult> {
    if (!ctx.apiKey) {
      return {
        status: 'needs_auth',
        capabilities: { usage: 'needs_auth', cost: 'needs_auth', quota: 'needs_auth', models: 'needs_auth' },
        detail: '尚未配置 Anthropic API Key',
      };
    }
    const base = (ctx.endpointUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/models`, {
        headers: { 'x-api-key': ctx.apiKey, 'anthropic-version': '2023-06-01' },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 401 || res.status === 403) {
        return {
          status: 'needs_auth',
          capabilities: { usage: 'needs_auth', cost: 'needs_auth', quota: 'needs_auth', models: 'needs_auth' },
          detail: `Anthropic 认证失败 (HTTP ${res.status})`,
        };
      }
      if (!res.ok) {
        return {
          status: 'degraded',
          capabilities: { usage: 'unknown', cost: 'unknown', quota: 'unknown', models: 'unknown' },
          detail: `Anthropic 返回 HTTP ${res.status}`,
        };
      }
      return {
        status: 'connected',
        capabilities: { usage: 'unsupported', cost: 'unsupported', quota: 'unsupported', models: 'available' },
        detail: 'Anthropic API 连接探测通过（只读 /v1/models）',
      };
    } catch (err) {
      return {
        status: 'degraded',
        capabilities: { usage: 'unknown', cost: 'unknown', quota: 'unknown', models: 'unknown' },
        detail: `连接异常：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },

  async collect(): Promise<CollectResult> {
    return {
      usageFacts: [],
      quotas: [],
      detail: 'Anthropic 标准密钥不含 Admin Usage 权限；请添加 Claude Code 本地连接或导入官方账单 CSV/JSON。',
    };
  },
};

export const geminiApiAdapter: ProviderAdapter = {
  id: 'google:gemini-api',
  version: '1.0.0',

  async probe(ctx: AdapterContext): Promise<ProbeResult> {
    if (!ctx.apiKey) {
      return {
        status: 'needs_auth',
        capabilities: { usage: 'needs_auth', cost: 'needs_auth', quota: 'needs_auth', models: 'needs_auth' },
        detail: '尚未配置 Gemini API Key',
      };
    }
    const base = (ctx.endpointUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/models`, {
        headers: { 'x-goog-api-key': ctx.apiKey },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 401 || res.status === 403) {
        return {
          status: 'needs_auth',
          capabilities: { usage: 'needs_auth', cost: 'needs_auth', quota: 'needs_auth', models: 'needs_auth' },
          detail: `Gemini API 认证失败 (HTTP ${res.status})`,
        };
      }
      if (!res.ok) {
        return {
          status: 'degraded',
          capabilities: { usage: 'unknown', cost: 'unknown', quota: 'unknown', models: 'unknown' },
          detail: `Gemini API 返回 HTTP ${res.status}`,
        };
      }
      return {
        status: 'connected',
        capabilities: { usage: 'unsupported', cost: 'unsupported', quota: 'unsupported', models: 'available' },
        detail: 'Gemini API 连接探测通过（只读 /v1beta/models）',
      };
    } catch (err) {
      return {
        status: 'degraded',
        capabilities: { usage: 'unknown', cost: 'unknown', quota: 'unknown', models: 'unknown' },
        detail: `连接异常：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },

  async collect(): Promise<CollectResult> {
    return {
      usageFacts: [],
      quotas: [],
      detail: 'Gemini API 暂不提供历史用量查询接口；可通过官方导出 JSON/CSV 导入用量。',
    };
  },
};
