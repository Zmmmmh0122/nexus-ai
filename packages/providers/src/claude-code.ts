import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { UsageFactInput } from '@nexus-ai/contracts';
import type { AdapterContext, CollectResult, ProbeResult, ProviderAdapter } from './types.js';

function defaultClaudeProjectsDir(): string {
  return path.join(os.homedir(), '.claude', 'projects');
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

function inferProviderFromModel(model: string): string {
  const m = model.toLowerCase();
  if (m.includes('deepseek')) return 'deepseek';
  if (m.includes('gemini')) return 'google';
  if (m.includes('gpt') || m.startsWith('o1') || m.startsWith('o3')) return 'openai';
  return 'anthropic';
}

export function parseClaudeCodeJsonlLines(
  lines: string[],
  meta: { connectionId: string; accountId: string; fileTag: string },
): UsageFactInput[] {
  const facts: UsageFactInput[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]?.trim();
    if (!line) continue;
    try {
      const obj = JSON.parse(line) as {
        uuid?: string;
        timestamp?: string;
        message?: {
          id?: string;
          model?: string;
          usage?: {
            input_tokens?: number;
            output_tokens?: number;
            cache_read_input_tokens?: number;
            cache_creation_input_tokens?: number;
          };
        };
      };
      const usage = obj.message?.usage;
      if (!usage || (usage.input_tokens === undefined && usage.output_tokens === undefined)) continue;

      const cacheTokens = (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
      const recordId = obj.message?.id || obj.uuid || `${meta.fileTag}:L${i + 1}`;

      const modelName = obj.message?.model ?? 'claude-unknown';

      facts.push({
        provider: inferProviderFromModel(modelName),
        source: 'claude-code',
        source_kind: 'cli_report',
        connection_id: meta.connectionId,
        account_id: meta.accountId,
        model: modelName,
        source_record_id: recordId,
        granularity: 'request',
        timestamp: obj.timestamp ?? new Date().toISOString(),
        input_tokens: usage.input_tokens ?? 0,
        output_tokens: usage.output_tokens ?? 0,
        cache_tokens: cacheTokens > 0 ? cacheTokens : null,
        reasoning_tokens: null,
        token_semantics: { cache: 'separate', reasoning: 'unknown' },
        measurement: 'reported',
        coverage: 'partial',
        parser_version: 'claude-code-jsonl-1.0.0',
      });
    } catch {
      // skip malformed line
    }
  }
  return facts;
}

export const claudeCodeAdapter: ProviderAdapter = {
  id: 'anthropic:claude-code',
  version: '1.0.0',

  async probe(ctx: AdapterContext): Promise<ProbeResult> {
    const targetDir = ctx.localPath || defaultClaudeProjectsDir();
    if (!fs.existsSync(targetDir)) {
      return {
        status: 'disconnected',
        capabilities: { usage: 'unknown', cost: 'unsupported', quota: 'unsupported', models: 'unsupported' },
        detail: `未检测到本机 Claude Code 日志目录：${targetDir}`,
      };
    }
    const files = walkJsonlFiles(targetDir);
    return {
      status: 'connected',
      capabilities: { usage: 'available', cost: 'unsupported', quota: 'unsupported', models: 'unsupported' },
      detail: `已检测到 ${files.length} 个 Claude Code 会话日志文件`,
    };
  },

  async collect(ctx: AdapterContext): Promise<CollectResult> {
    const targetDir = ctx.localPath || defaultClaudeProjectsDir();
    if (!fs.existsSync(targetDir)) {
      return { usageFacts: [], quotas: [], detail: `目录不存在：${targetDir}` };
    }
    const files = walkJsonlFiles(targetDir);
    const facts: UsageFactInput[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const parsed = parseClaudeCodeJsonlLines(content.split(/\r?\n/), {
        connectionId: ctx.connectionId,
        accountId: ctx.accountId,
        fileTag: path.basename(file),
      });
      facts.push(...parsed);
    }
    return {
      usageFacts: facts,
      quotas: [],
      detail: `扫描 ${files.length} 个文件，解析到 ${facts.length} 条 Claude Code 用量记录`,
    };
  },
};
