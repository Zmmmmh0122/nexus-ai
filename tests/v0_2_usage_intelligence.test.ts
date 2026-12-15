import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NexusService } from '../apps/service/src/server.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-ai-v02-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Nexus AI V0.2 Usage Intelligence (A02–A05)', () => {
  it('A02 & A03: deduplicates repeated imports and applies exact cache/reasoning token semantics', async () => {
    const dir = createTempDir();
    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();

    try {
      const record = {
        provider: 'anthropic',
        source: 'claude-code',
        source_kind: 'cli_report',
        connection_id: 'conn_01',
        account_id: 'acct_01',
        model: 'claude-sonnet-4',
        source_record_id: 'req_a03_unique',
        granularity: 'request',
        timestamp: new Date().toISOString(),
        input_tokens: 12000,
        output_tokens: 3500,
        cache_tokens: 8000,
        reasoning_tokens: null,
        token_semantics: { cache: 'included_in_input', reasoning: 'unknown' },
        measurement: 'reported',
        coverage: 'partial',
      };

      // Import the exact same record twice
      const r1 = await fetch(`http://127.0.0.1:${port}/v1/usage/import`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: [record] }),
      });
      expect(r1.status).toBe(200);
      expect(await r1.json()).toEqual({ inserted: 1, duplicates: 0 });

      const r2 = await fetch(`http://127.0.0.1:${port}/v1/usage/import`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: [record] }),
      });
      expect(r2.status).toBe(200);
      expect(await r2.json()).toEqual({ inserted: 0, duplicates: 1 });

      // Verify A03: input 12000 (includes 8000 cache) + output 3500 = 15500, cache 8000 separate, reasoning null
      const sumRes = await fetch(`http://127.0.0.1:${port}/v1/usage/summary?range=24h`, {
        headers: { Authorization: `Bearer ${desktopToken}` },
      });
      expect(sumRes.status).toBe(200);
      const summary = (await sumRes.json()) as {
        totals: {
          request_count: number;
          total_tokens: number;
          input_tokens: number;
          output_tokens: number;
          cache_tokens: number;
          reasoning_tokens: number | null;
        };
      };
      expect(summary.totals.request_count).toBe(1);
      expect(summary.totals.total_tokens).toBe(15500);
      expect(summary.totals.cache_tokens).toBe(8000);
      expect(summary.totals.reasoning_tokens).toBeNull();
    } finally {
      await service.stop();
    }
  });

  it('A04: separates confirmed actual spend (20.00 sub + 3.00 api - 0.50 refund = 22.50) from estimated cost and never mixes currencies', async () => {
    const dir = createTempDir();
    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();

    try {
      const postCharge = (body: Record<string, unknown>) =>
        fetch(`http://127.0.0.1:${port}/v1/charges`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

      await postCharge({ provider: 'openai', charge_type: 'subscription', amount: '20.00', currency: 'USD', source_record_id: 'sub_1' });
      await postCharge({ provider: 'openai', charge_type: 'api_actual', amount: '3.00', currency: 'USD', source_record_id: 'api_1' });
      await postCharge({ provider: 'openai', charge_type: 'refund', amount: '-0.50', currency: 'USD', source_record_id: 'ref_1' });
      await postCharge({ provider: 'deepseek', charge_type: 'api_actual', amount: '50.00', currency: 'CNY', source_record_id: 'cny_1' });

      // Add a usage fact whose estimated USD cost is $1.20 (should NOT be added to confirmed 22.50!)
      await fetch(`http://127.0.0.1:${port}/v1/usage/import`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          records: [
            {
              provider: 'openai',
              source: 'chatgpt',
              connection_id: 'conn_sub',
              account_id: 'acct_sub',
              model: 'gpt-4o',
              source_record_id: 'est_1',
              timestamp: new Date().toISOString(),
              input_tokens: 100000,
              output_tokens: 95000,
              cost: '1.20',
              currency: 'USD',
              measurement: 'estimated',
            },
          ],
        }),
      });

      const sumRes = await fetch(`http://127.0.0.1:${port}/v1/usage/summary?range=30d`, {
        headers: { Authorization: `Bearer ${desktopToken}` },
      });
      const summary = (await sumRes.json()) as {
        costs_by_currency: Array<{
          currency: string;
          confirmed_total: string;
          estimated_api_cost: string | null;
        }>;
      };

      const usd = summary.costs_by_currency.find((c) => c.currency === 'USD');
      const cny = summary.costs_by_currency.find((c) => c.currency === 'CNY');
      expect(usd?.confirmed_total).toBe('22.50');
      expect(usd?.estimated_api_cost).toBe('1.2000');
      expect(cny?.confirmed_total).toBe('50.00');
    } finally {
      await service.stop();
    }
  });

  it('A05: keeps 5h & weekly windows independent, preserves unknown balance, and disables prediction on stale snapshots', async () => {
    const dir = createTempDir();
    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();

    try {
      const postQuota = (body: Record<string, unknown>) =>
        fetch(`http://127.0.0.1:${port}/v1/quotas`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

      const now = Date.now();
      // Account A: 5h window (fresh, 2 samples -> computes burn rate)
      await postQuota({
        account_id: 'acct_a',
        provider: 'anthropic',
        quota_scope: 'Claude Pro',
        window_id: '5h',
        unit: 'messages',
        limit_value: 45,
        used_value: 10,
        observed_at: new Date(now - 3600_000).toISOString(),
        reset_at: new Date(now + 4 * 3600_000).toISOString(),
      });
      await postQuota({
        account_id: 'acct_a',
        provider: 'anthropic',
        quota_scope: 'Claude Pro',
        window_id: '5h',
        unit: 'messages',
        limit_value: 45,
        used_value: 25,
        observed_at: new Date(now).toISOString(),
        reset_at: new Date(now + 4 * 3600_000).toISOString(),
      });

      // Account A: weekly window (independent)
      await postQuota({
        account_id: 'acct_a',
        provider: 'anthropic',
        quota_scope: 'Claude Pro',
        window_id: 'weekly',
        unit: 'messages',
        limit_value: 500,
        used_value: 100,
        observed_at: new Date(now).toISOString(),
      });

      // Account B: unknown balance (must stay null, NOT 0)
      await postQuota({
        account_id: 'acct_b',
        provider: 'openai',
        quota_scope: 'ChatGPT Plus',
        window_id: '5h',
        unit: 'messages',
        limit_value: null,
        used_value: null,
        remaining_value: null,
        observed_at: new Date(now).toISOString(),
      });

      // Account C: stale snapshot (> 6 hours old -> must NOT predict exhaustion)
      await postQuota({
        account_id: 'acct_c',
        provider: 'cursor',
        quota_scope: 'Cursor Pro',
        window_id: 'monthly',
        unit: 'requests',
        limit_value: 500,
        used_value: 400,
        observed_at: new Date(now - 10 * 3600_000).toISOString(),
      });

      const qRes = await fetch(`http://127.0.0.1:${port}/v1/quotas`, {
        headers: { Authorization: `Bearer ${desktopToken}` },
      });
      const { items } = (await qRes.json()) as {
        items: Array<{
          account_id: string;
          window_id: string;
          remaining_value: number | null;
          burn_rate_per_hour: number | null;
          predicted_exhaust_at: string | null;
          stale: boolean;
        }>;
      };

      const a5h = items.find((i) => i.account_id === 'acct_a' && i.window_id === '5h');
      const aWk = items.find((i) => i.account_id === 'acct_a' && i.window_id === 'weekly');
      const b5h = items.find((i) => i.account_id === 'acct_b');
      const cMo = items.find((i) => i.account_id === 'acct_c');

      expect(a5h?.remaining_value).toBe(20);
      expect(a5h?.burn_rate_per_hour).toBe(15);
      expect(a5h?.predicted_exhaust_at).toBeTruthy();
      expect(aWk?.remaining_value).toBe(400);
      expect(b5h?.remaining_value).toBeNull();
      expect(cMo?.stale).toBe(true);
      expect(cMo?.predicted_exhaust_at).toBeNull();
    } finally {
      await service.stop();
    }
  });

  it('Claude Code local adapter scans JSONL logs and ingests reported usage cleanly', async () => {
    const dir = createTempDir();
    const claudeDir = path.join(dir, 'claude-logs');
    fs.mkdirSync(claudeDir, { recursive: true });
    fs.writeFileSync(
      path.join(claudeDir, 'session-1.jsonl'),
      [
        JSON.stringify({
          uuid: 'u1',
          timestamp: new Date().toISOString(),
          message: {
            id: 'msg_cc_1',
            model: 'claude-sonnet-4-20250514',
            usage: { input_tokens: 4200, output_tokens: 1300, cache_read_input_tokens: 2000 },
          },
        }),
      ].join('\n'),
      'utf8',
    );

    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();
    try {
      const addRes = await fetch(`http://127.0.0.1:${port}/v1/connections`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'anthropic',
          source: 'claude-code',
          account_label: 'Local Claude Code Test',
          local_path: claudeDir,
        }),
      });
      expect(addRes.status).toBe(201);
      const { connection } = (await addRes.json()) as { connection: { id: string; status: string } };
      expect(connection.status).toBe('connected');

      const syncRes = await fetch(`http://127.0.0.1:${port}/v1/connections/${connection.id}/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${desktopToken}` },
      });
      expect(syncRes.status).toBe(200);
      const syncData = (await syncRes.json()) as { inserted_facts: number };
      expect(syncData.inserted_facts).toBe(1);
    } finally {
      await service.stop();
    }
  });

  it('Codex & Gemini local account adapters sync zero-API-key session tokens, reasoning tokens, and 5h/weekly subscription quotas', async () => {
    const dir = createTempDir();
    const codexRoot = path.join(dir, 'mock-codex');
    const codexSessions = path.join(codexRoot, 'sessions');
    fs.mkdirSync(codexSessions, { recursive: true });
    const nowIso = new Date().toISOString();

    fs.writeFileSync(
      path.join(codexSessions, 'rollout-1.jsonl'),
      [
        JSON.stringify({ timestamp: nowIso, type: 'turn_context', payload: { model: 'gpt-6.3-astra' } }),
        JSON.stringify({
          timestamp: nowIso,
          type: 'event_msg',
          payload: {
            type: 'token_count',
            info: {
              last_token_usage: {
                input_tokens: 15000,
                cached_input_tokens: 9000,
                output_tokens: 500,
                reasoning_output_tokens: 120,
                total_tokens: 15500,
              },
              total_token_usage: { total_tokens: 15500 },
            },
            rate_limits: {
              plan_type: 'plus',
              primary: { used_percent: 12, window_minutes: 300, resets_at: Math.floor(Date.now() / 1000) + 7200 },
              secondary: { used_percent: 89, window_minutes: 10080, resets_at: Math.floor(Date.now() / 1000) + 86400 },
            },
          },
        }),
      ].join('\n'),
      'utf8',
    );

    const geminiRoot = path.join(dir, 'mock-gemini');
    const agyLogDir = path.join(geminiRoot, 'antigravity', 'brain', 'conv-1', '.system_generated', 'logs');
    fs.mkdirSync(agyLogDir, { recursive: true });
    fs.writeFileSync(
      path.join(agyLogDir, 'transcript.jsonl'),
      JSON.stringify({
        step_index: 1,
        created_at: nowIso,
        model: 'gemini-4-neon-medium',
        input_tokens: 3000,
        cache_read_tokens: 12000,
        output_tokens: 800,
      }),
      'utf8',
    );

    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();
    const headers = { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' };

    try {
      const c1 = (await (
        await fetch(`http://127.0.0.1:${port}/v1/connections`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            provider: 'openai',
            source: 'codex-local',
            account_label: 'Local Codex Plus',
            local_path: codexRoot,
          }),
        })
      ).json()) as { connection: { id: string } };

      const c2 = (await (
        await fetch(`http://127.0.0.1:${port}/v1/connections`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            provider: 'google',
            source: 'gemini-local',
            account_label: 'Local Gemini',
            local_path: geminiRoot,
          }),
        })
      ).json()) as { connection: { id: string } };

      const s1 = (await (
        await fetch(`http://127.0.0.1:${port}/v1/connections/${c1.connection.id}/sync`, { method: 'POST', headers })
      ).json()) as { inserted_facts: number; quotas_updated: number };
      expect(s1.inserted_facts).toBe(1);
      expect(s1.quotas_updated).toBe(2);

      const s2 = (await (
        await fetch(`http://127.0.0.1:${port}/v1/connections/${c2.connection.id}/sync`, { method: 'POST', headers })
      ).json()) as { inserted_facts: number };
      expect(s2.inserted_facts).toBe(1);

      // Also test browser extension visible web quota observation (zero cookie access)
      const obsRes = await fetch(`http://127.0.0.1:${port}/v1/observations`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          page_url: 'https://claude.ai/settings/usage',
          quota_scope: 'Claude Web 5h',
          percent_used: 42,
        }),
      });
      expect(obsRes.status).toBe(201);

      const sumRes = await fetch(`http://127.0.0.1:${port}/v1/usage/summary?range=24h`, { headers });
      const summary = (await sumRes.json()) as {
        totals: { total_tokens: number; reasoning_tokens: number };
        quotas: Array<{ window_id: string; percent_used: number | null }>;
      };
      // Codex: 15500 (cache included) + Gemini: 3000 + 12000 + 800 (cache separate) = 31300
      expect(summary.totals.total_tokens).toBe(31300);
      expect(summary.totals.reasoning_tokens).toBe(120);
      expect(summary.quotas.some((q) => q.window_id === 'weekly' && q.percent_used === 89)).toBe(true);
      expect(summary.quotas.some((q) => q.window_id === 'web_observed' && q.percent_used === 42)).toBe(true);

      // Verify /v1/usage/telemetry separates OpenAI, Google, and Anthropic & builds 7x36 heatmap + donuts
      const telRes = await fetch(`http://127.0.0.1:${port}/v1/usage/telemetry?range=7d&provider=all`, { headers });
      expect(telRes.status).toBe(200);
      const tel = (await telRes.json()) as {
        companies: Array<{ id: string; requests: number; estimated_cost_usd: number }>;
        heatmap: { rows: number; cols: number; cells: unknown[] };
        requests_card: { series: number[] };
        distributions: Array<{ model: string; cost_usd: number }>;
      };
      expect(tel.heatmap.rows).toBe(7);
      expect(tel.heatmap.cols).toBe(36);
      expect(tel.heatmap.cells.length).toBe(252);
      expect(tel.requests_card.series.length).toBe(24);
      expect(tel.companies.find((c) => c.id === 'openai')?.requests).toBe(1);
      expect(tel.companies.find((c) => c.id === 'google')?.requests).toBe(1);
      expect(tel.distributions.some((d) => d.model === 'gemini-4-neon' && d.cost_usd > 0)).toBe(true);
    } finally {
      await service.stop();
    }
  });
});
