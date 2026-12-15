import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CreateQuotaSnapshotInput, UsageFactInput } from '@nexus-ai/contracts';
import type { AdapterContext, CollectResult, ProbeResult, ProviderAdapter } from './types.js';

function defaultCodexDir(): string {
  return path.join(os.homedir(), '.codex');
}

function walkJsonlFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkJsonlFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      out.push(full);
    }
  }
  return out;
}

interface CodexRateLimitWindow {
  used_percent?: number;
  window_minutes?: number;
  resets_at?: number;
}

interface CodexRateLimits {
  limit_id?: string;
  plan_type?: string | null;
  primary?: CodexRateLimitWindow | null;
  secondary?: CodexRateLimitWindow | null;
}

export function parseCodexSessionJsonl(
  lines: string[],
  meta: { connectionId: string; accountId: string; fileTag: string },
): {
  facts: UsageFactInput[];
  latestQuota: { timestamp: string; rateLimits: CodexRateLimits } | null;
} {
  const facts: UsageFactInput[] = [];
  let currentModel = 'codex-default';
  let lastSeenTotalTokens = -1;
  let latestQuota: { timestamp: string; rateLimits: CodexRateLimits } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]?.trim();
    if (!raw) continue;
    try {
      const obj = JSON.parse(raw) as {
        timestamp?: string;
        type?: string;
        payload?: {
          type?: string;
          model?: string;
          info?: {
            last_token_usage?: {
              input_tokens?: number;
              cached_input_tokens?: number;
              cache_write_input_tokens?: number;
              output_tokens?: number;
              reasoning_output_tokens?: number;
              total_tokens?: number;
            };
            total_token_usage?: {
              total_tokens?: number;
            };
          } | null;
          rate_limits?: CodexRateLimits | null;
        };
      };

      if (obj.type === 'turn_context' && obj.payload?.model) {
        currentModel = obj.payload.model;
        continue;
      }

      if (obj.type === 'event_msg' && obj.payload?.type === 'token_count') {
        const ts = obj.timestamp ?? new Date().toISOString();
        if (obj.payload.rate_limits) {
          latestQuota = { timestamp: ts, rateLimits: obj.payload.rate_limits };
        }

        const lastUsage = obj.payload.info?.last_token_usage;
        const cumulativeTotal = obj.payload.info?.total_token_usage?.total_tokens;
        if (!lastUsage) continue;

        // Deduplicate repeated token_count heartbeats that carry the exact same cumulative total
        if (cumulativeTotal !== undefined && cumulativeTotal === lastSeenTotalTokens) {
          continue;
        }
        if (cumulativeTotal !== undefined) {
          lastSeenTotalTokens = cumulativeTotal;
        }

        const inputTokens = lastUsage.input_tokens ?? 0;
        const outputTokens = lastUsage.output_tokens ?? 0;
        if (inputTokens === 0 && outputTokens === 0) continue;

        const cacheTokens = (lastUsage.cached_input_tokens ?? 0) + (lastUsage.cache_write_input_tokens ?? 0);
        const reasoningTokens =
          lastUsage.reasoning_output_tokens !== undefined ? lastUsage.reasoning_output_tokens : null;

        facts.push({
          provider: 'openai',
          source: 'codex-local',
          source_kind: 'local_account_session',
          connection_id: meta.connectionId,
          account_id: meta.accountId,
          model: currentModel,
          source_record_id: `${meta.fileTag}:tc:${cumulativeTotal ?? i}`,
          granularity: 'request',
          timestamp: ts,
          input_tokens: inputTokens,
          output_tokens: outputTokens,
          cache_tokens: cacheTokens > 0 ? cacheTokens : 0,
          reasoning_tokens: reasoningTokens,
          // In Codex rollout logs: input_tokens + output_tokens === total_tokens
          token_semantics: {
            cache: 'included_in_input',
            reasoning: 'included_in_output',
          },
          measurement: 'reported',
          coverage: 'complete',
          parser_version: 'codex-local-1.0.0',
        });
      }
    } catch {
      // ignore malformed line
    }
  }

  return { facts, latestQuota };
}

function windowLabelFromMinutes(mins: number | undefined, fallback: string): string {
  if (!mins) return fallback;
  if (mins === 300) return '5h';
  if (mins === 10080) return 'weekly';
  if (mins % 1440 === 0) return `${mins / 1440}d`;
  if (mins % 60 === 0) return `${mins / 60}h`;
  return `${mins}m`;
}

export const codexLocalAdapter: ProviderAdapter = {
  id: 'openai:codex-local',
  version: '1.0.0',

  async probe(ctx: AdapterContext): Promise<ProbeResult> {
    const baseDir = ctx.localPath || defaultCodexDir();
    const sessionsDir = path.join(baseDir, 'sessions');
    const archivedDir = path.join(baseDir, 'archived_sessions');
    if (!fs.existsSync(baseDir)) {
      return {
        status: 'disconnected',
        capabilities: { usage: 'unknown', cost: 'unsupported', quota: 'unknown', models: 'unsupported' },
        detail: `未检测到本机 Codex 账号目录：${baseDir}`,
      };
    }
    const files = [...walkJsonlFiles(sessionsDir), ...walkJsonlFiles(archivedDir)];
    return {
      status: 'connected',
      capabilities: {
        usage: 'available',
        cost: 'unsupported',
        quota: 'available',
        models: 'available',
      },
      detail: `已连接本机 ChatGPT / Codex 账号（${files.length} 个会话文件，含 5h 与每周真实订阅额度）`,
    };
  },

  async collect(ctx: AdapterContext): Promise<CollectResult> {
    const baseDir = ctx.localPath || defaultCodexDir();
    const files = [
      ...walkJsonlFiles(path.join(baseDir, 'sessions')),
      ...walkJsonlFiles(path.join(baseDir, 'archived_sessions')),
    ];
    if (files.length === 0) {
      return { usageFacts: [], quotas: [], detail: '本机 Codex 目录暂无会话记录' };
    }

    const usageFacts: UsageFactInput[] = [];
    let newestQuota: { timestamp: string; rateLimits: CodexRateLimits } | null = null;

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const parsed = parseCodexSessionJsonl(content.split(/\r?\n/), {
        connectionId: ctx.connectionId,
        accountId: ctx.accountId,
        fileTag: path.basename(file),
      });
      usageFacts.push(...parsed.facts);

      if (
        parsed.latestQuota &&
        (!newestQuota || Date.parse(parsed.latestQuota.timestamp) >= Date.parse(newestQuota.timestamp))
      ) {
        newestQuota = parsed.latestQuota;
      }
    }

    const quotas: CreateQuotaSnapshotInput[] = [];
    if (newestQuota) {
      const rl = newestQuota.rateLimits;
      const planSuffix = rl.plan_type ? ` (${rl.plan_type.toUpperCase()})` : '';
      const scopeName = `ChatGPT / Codex 本地订阅${planSuffix}`;

      if (rl.primary && rl.primary.used_percent !== undefined) {
        const used = Number(rl.primary.used_percent);
        quotas.push({
          account_id: ctx.accountId,
          provider: 'openai',
          quota_scope: scopeName,
          window_id: windowLabelFromMinutes(rl.primary.window_minutes, '5h'),
          window_type: 'fixed',
          unit: '%',
          limit_value: 100,
          used_value: used,
          remaining_value: Math.max(0, Number((100 - used).toFixed(1))),
          percent_used: used,
          reset_at: rl.primary.resets_at ? new Date(rl.primary.resets_at * 1000).toISOString() : null,
          observed_at: newestQuota.timestamp,
          measurement: 'reported',
          source_label: '本机 Codex 账号会话实测',
        });
      }

      if (rl.secondary && rl.secondary.used_percent !== undefined) {
        const used = Number(rl.secondary.used_percent);
        quotas.push({
          account_id: ctx.accountId,
          provider: 'openai',
          quota_scope: scopeName,
          window_id: windowLabelFromMinutes(rl.secondary.window_minutes, 'weekly'),
          window_type: 'fixed',
          unit: '%',
          limit_value: 100,
          used_value: used,
          remaining_value: Math.max(0, Number((100 - used).toFixed(1))),
          percent_used: used,
          reset_at: rl.secondary.resets_at ? new Date(rl.secondary.resets_at * 1000).toISOString() : null,
          observed_at: newestQuota.timestamp,
          measurement: 'reported',
          source_label: '本机 Codex 账号会话实测',
        });
      }
    }

    return {
      usageFacts,
      quotas,
      detail: `已从本机 ChatGPT / Codex 账号同步 ${usageFacts.length} 次调用与 ${quotas.length} 个订阅额度窗口`,
    };
  },
};
