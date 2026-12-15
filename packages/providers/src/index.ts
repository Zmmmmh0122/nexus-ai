import type { ProviderId, UsageFactInput } from '@nexus-ai/contracts';
import { claudeCodeAdapter, parseClaudeCodeJsonlLines } from './claude-code.js';
import { codexLocalAdapter, parseCodexSessionJsonl } from './codex-local.js';
import { geminiLocalAdapter, parseGeminiLocalTranscriptLines } from './gemini-local.js';
import { anthropicApiAdapter, geminiApiAdapter, openAiCompatibleAdapter } from './openai-compatible.js';
import type { ProviderAdapter } from './types.js';

export type { AdapterContext, CollectResult, ProbeResult, ProviderAdapter } from './types.js';
export { parseClaudeCodeJsonlLines, parseCodexSessionJsonl, parseGeminiLocalTranscriptLines };

export function resolveAdapter(provider: ProviderId, source: string): ProviderAdapter {
  if (provider === 'openai' && (source === 'codex-local' || source === 'codex')) {
    return codexLocalAdapter;
  }
  if (provider === 'anthropic' && source === 'claude-code') {
    return claudeCodeAdapter;
  }
  if (provider === 'google' && (source === 'gemini-local' || source === 'gemini-cli')) {
    return geminiLocalAdapter;
  }
  if (provider === 'anthropic') {
    return anthropicApiAdapter;
  }
  if (provider === 'google') {
    return geminiApiAdapter;
  }
  return openAiCompatibleAdapter;
}

/**
 * Parses official exported JSON array or CSV rows into normalized UsageFactInput[].
 * Supports standard Nexus export format as well as generic CSV columns:
 * provider,model,timestamp,input_tokens,output_tokens,cache_tokens,reasoning_tokens,source_record_id
 */
export function parseImportedUsageText(
  rawText: string,
  defaults: { connectionId: string; accountId: string; provider?: string; source?: string },
): UsageFactInput[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as unknown;
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    return arr.map((item, idx) => {
      const r = item as Record<string, unknown>;
      return {
        provider: String(r.provider ?? defaults.provider ?? 'openai'),
        source: String(r.source ?? defaults.source ?? 'official_export'),
        source_kind: 'official_export',
        connection_id: String(r.connection_id ?? defaults.connectionId),
        account_id: String(r.account_id ?? defaults.accountId),
        model: String(r.model ?? 'unknown-model'),
        source_record_id: String(r.source_record_id ?? r.id ?? `import_${idx}_${r.timestamp ?? Date.now()}`),
        granularity: (r.granularity as UsageFactInput['granularity']) ?? 'request',
        timestamp: String(r.timestamp ?? new Date().toISOString()),
        input_tokens: r.input_tokens !== undefined && r.input_tokens !== null ? Number(r.input_tokens) : null,
        output_tokens: r.output_tokens !== undefined && r.output_tokens !== null ? Number(r.output_tokens) : null,
        cache_tokens: r.cache_tokens !== undefined && r.cache_tokens !== null ? Number(r.cache_tokens) : null,
        reasoning_tokens:
          r.reasoning_tokens !== undefined && r.reasoning_tokens !== null ? Number(r.reasoning_tokens) : null,
        token_semantics: (r.token_semantics as UsageFactInput['token_semantics']) ?? {
          cache: 'unknown',
          reasoning: 'unknown',
        },
        cost: r.cost !== undefined && r.cost !== null ? String(r.cost) : null,
        currency: r.currency ? String(r.currency) : null,
        measurement: (r.measurement as UsageFactInput['measurement']) ?? 'reported',
        coverage: (r.coverage as UsageFactInput['coverage']) ?? 'partial',
        parser_version: 'import-json-1.0.0',
      };
    });
  }

  // CSV parser
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = lines[0]!.split(',').map((h) => h.trim().toLowerCase());
  const facts: UsageFactInput[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i]!.split(',').map((c) => c.trim());
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? '';
    });
    if (!row.model && !row.input_tokens && !row.output_tokens) continue;

    facts.push({
      provider: row.provider || defaults.provider || 'openai',
      source: row.source || defaults.source || 'csv_import',
      source_kind: 'official_export',
      connection_id: defaults.connectionId,
      account_id: defaults.accountId,
      model: row.model || 'unknown-model',
      source_record_id: row.source_record_id || row.id || `csv_${i}_${row.timestamp || Date.now()}`,
      granularity: 'request',
      timestamp: row.timestamp || new Date().toISOString(),
      input_tokens: row.input_tokens ? Number(row.input_tokens) : null,
      output_tokens: row.output_tokens ? Number(row.output_tokens) : null,
      cache_tokens: row.cache_tokens ? Number(row.cache_tokens) : null,
      reasoning_tokens: row.reasoning_tokens ? Number(row.reasoning_tokens) : null,
      token_semantics: { cache: 'unknown', reasoning: 'unknown' },
      cost: row.cost || null,
      currency: row.currency || null,
      measurement: 'reported',
      coverage: 'partial',
      parser_version: 'import-csv-1.0.0',
    });
  }

  return facts;
}
