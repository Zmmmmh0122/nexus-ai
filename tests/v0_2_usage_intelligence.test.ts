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
});
