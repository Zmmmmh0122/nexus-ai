import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { UsageFactInput } from '@nexus-ai/contracts';
import type { AdapterContext, CollectResult, ProbeResult, ProviderAdapter } from './types.js';

function defaultGeminiDir(): string {
  return path.join(os.homedir(), '.gemini');
}

function inferCompanyFromModel(model: string): 'google' | 'anthropic' | 'openai' | 'deepseek' {
  const m = model.toLowerCase();
  if (m.includes('claude')) return 'anthropic';
  if (m.includes('gpt') || m.startsWith('o1') || m.startsWith('o3') || m.startsWith('o4') || m.includes('codex')) {
    return 'openai';
  }
  if (m.includes('deepseek')) return 'deepseek';
  return 'google';
}

function findTranscriptFiles(baseGeminiDir: string): string[] {
  const results: string[] = [];
  for (const sub of ['antigravity', 'antigravity-cli']) {
    const brainDir = path.join(baseGeminiDir, sub, 'brain');
    if (fs.existsSync(brainDir)) {
      for (const conv of fs.readdirSync(brainDir, { withFileTypes: true })) {
        if (!conv.isDirectory()) continue;
        const tf = path.join(brainDir, conv.name, '.system_generated', 'logs', 'transcript.jsonl');
        if (fs.existsSync(tf)) results.push(tf);
      }
    }
  }

  // Also scan ~/.gemini/tmp/**/chats/*.json for Gemini CLI local sessions
  const tmpDir = path.join(baseGeminiDir, 'tmp');
  if (fs.existsSync(tmpDir)) {
    const walk = (d: string) => {
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && entry.name.endsWith('.json') && full.includes(`${path.sep}chats${path.sep}`)) {
          results.push(full);
        }
      }
    };
    walk(tmpDir);
  }

  return results;
}

export function parseGeminiLocalTranscriptLines(
  lines: string[],
  meta: { connectionId: string; accountId: string; convTag: string },
): UsageFactInput[] {
  const facts: UsageFactInput[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]?.trim();
    if (!raw) continue;
    try {
      const obj = JSON.parse(raw) as {
        step_index?: number;
        created_at?: string;
        model?: string;
        input_tokens?: number;
        cache_read_tokens?: number;
        output_tokens?: number;
      };
      if (obj.input_tokens === undefined && obj.output_tokens === undefined) continue;
      const inTok = obj.input_tokens ?? 0;
      const outTok = obj.output_tokens ?? 0;
      const cacheTok = obj.cache_read_tokens ?? 0;
      if (inTok === 0 && outTok === 0 && cacheTok === 0) continue;

      const modelName = obj.model ?? 'gemini-local';
      facts.push({
        provider: inferCompanyFromModel(modelName),
        source: 'gemini-local',
        source_kind: 'local_account_session',
        connection_id: meta.connectionId,
        account_id: meta.accountId,
        model: modelName,
        source_record_id: `${meta.convTag}:step:${obj.step_index ?? i}`,
        granularity: 'request',
        timestamp: obj.created_at ?? new Date().toISOString(),
        input_tokens: inTok,
        output_tokens: outTok,
        cache_tokens: cacheTok > 0 ? cacheTok : 0,
        reasoning_tokens: null,
        // In Gemini/Antigravity transcripts, cache_read_tokens is reported separately from input_tokens
        token_semantics: { cache: 'separate', reasoning: 'unknown' },
        measurement: 'reported',
        coverage: 'complete',
        parser_version: 'gemini-local-1.0.0',
      });
    } catch {
      // skip malformed line
    }
  }
  return facts;
}

export const geminiLocalAdapter: ProviderAdapter = {
  id: 'google:gemini-local',
  version: '1.0.0',

  async probe(ctx: AdapterContext): Promise<ProbeResult> {
    const baseDir = ctx.localPath || defaultGeminiDir();
    if (!fs.existsSync(baseDir)) {
      return {
        status: 'disconnected',
        capabilities: { usage: 'unknown', cost: 'unsupported', quota: 'unsupported', models: 'unsupported' },
        detail: `未检测到本机 Gemini / Antigravity 目录：${baseDir}`,
      };
    }
    const files = findTranscriptFiles(baseDir);
    return {
      status: 'connected',
      capabilities: { usage: 'available', cost: 'unsupported', quota: 'unsupported', models: 'available' },
      detail: `已连接本机 Google Gemini / Antigravity 账号（${files.length} 个会话日志）`,
    };
  },

  async collect(ctx: AdapterContext): Promise<CollectResult> {
    const baseDir = ctx.localPath || defaultGeminiDir();
    const files = findTranscriptFiles(baseDir);
    const usageFacts: UsageFactInput[] = [];

    for (const file of files) {
      if (file.endsWith('.jsonl')) {
        const convId = path.basename(path.dirname(path.dirname(path.dirname(file))));
        const content = fs.readFileSync(file, 'utf8');
        usageFacts.push(
          ...parseGeminiLocalTranscriptLines(content.split(/\r?\n/), {
            connectionId: ctx.connectionId,
            accountId: ctx.accountId,
            convTag: convId,
          }),
        );
      } else if (file.endsWith('.json')) {
        try {
          const chat = JSON.parse(fs.readFileSync(file, 'utf8')) as {
            sessionId?: string;
            messages?: Array<{
              id?: string;
              timestamp?: string;
              model?: string;
              tokens?: { input?: number; output?: number; cached?: number; thoughts?: number };
            }>;
          };
          for (const m of chat.messages ?? []) {
            if (!m.tokens) continue;
            usageFacts.push({
              provider: 'google',
              source: 'gemini-cli-local',
              source_kind: 'local_account_session',
              connection_id: ctx.connectionId,
              account_id: ctx.accountId,
              model: m.model ?? 'gemini-cli',
              source_record_id: `${chat.sessionId ?? path.basename(file)}:${m.id ?? m.timestamp}`,
              granularity: 'request',
              timestamp: m.timestamp ?? new Date().toISOString(),
              input_tokens: m.tokens.input ?? 0,
              output_tokens: m.tokens.output ?? 0,
              cache_tokens: m.tokens.cached ?? 0,
              reasoning_tokens: m.tokens.thoughts ?? null,
              token_semantics: { cache: 'included_in_input', reasoning: 'separate' },
              measurement: 'reported',
              coverage: 'complete',
              parser_version: 'gemini-cli-1.0.0',
            });
          }
        } catch {
          // skip unreadable file
        }
      }
    }

    return {
      usageFacts,
      quotas: [],
      detail: `已从本机 Gemini / Antigravity 账号同步 ${usageFacts.length} 条模型调用记录`,
    };
  },
};
