import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NexusService } from '../apps/service/src/server.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-ai-v04-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Nexus AI V0.4 Intelligence Center (Models & Prompts)', () => {
  it('manages model catalog, syncs updated pricing to Usage estimates, and provides advisory recommendations', async () => {
    const dir = createTempDir();
    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();
    const headers = { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' };

    try {
      const listRes = await fetch(`http://127.0.0.1:${port}/v1/models`, { headers });
      expect(listRes.status).toBe(200);
      const { items } = (await listRes.json()) as { items: Array<{ id: string; model_id: string }> };
      expect(items.length).toBeGreaterThanOrEqual(8);

      // Add a custom model with custom pricing ($5/1M in, $10/1M out)
      const upsertRes = await fetch(`http://127.0.0.1:${port}/v1/models`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          provider: 'openai-compatible',
          model_id: 'qwen-coder-plus',
          display_name: 'Qwen Coder Plus',
          category: 'coding',
          input_per_1m: 5.0,
          output_per_1m: 10.0,
          recommended_scenarios: ['coding'],
        }),
      });
      expect(upsertRes.status).toBe(201);

      // Import 1M input + 1M output usage for qwen-coder-plus -> should estimate $15.0000 automatically!
      await fetch(`http://127.0.0.1:${port}/v1/usage/import`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          records: [
            {
              provider: 'openai-compatible',
              source: 'api',
              connection_id: 'conn_qwen',
              account_id: 'acct_qwen',
              model: 'qwen-coder-plus',
              source_record_id: 'req_qwen_1',
              timestamp: new Date().toISOString(),
              input_tokens: 1_000_000,
              output_tokens: 1_000_000,
              measurement: 'reported',
            },
          ],
        }),
      });

      const sumRes = await fetch(`http://127.0.0.1:${port}/v1/usage/summary?range=24h`, { headers });
      const summary = (await sumRes.json()) as {
        by_model: Array<{ model: string; estimated_cost_usd: string | null }>;
      };
      const qwenAgg = summary.by_model.find((m) => m.model === 'qwen-coder-plus');
      expect(qwenAgg?.estimated_cost_usd).toBe('15.0000');

      // Advisory recommendation respects maxInputPer1m budget filter
      const recRes = await fetch(`http://127.0.0.1:${port}/v1/models/recommend?scenario=reasoning&maxInputPer1m=3`, {
        headers,
      });
      expect(recRes.status).toBe(200);
      const recData = (await recRes.json()) as {
        advisory_only: boolean;
        items: Array<{ model: { input_per_1m: number } }>;
      };
      expect(recData.advisory_only).toBe(true);
      expect(recData.items.length).toBeGreaterThan(0);
      expect(recData.items.every((r) => r.model.input_per_1m <= 3)).toBe(true);
    } finally {
      await service.stop();
    }
  });

  it('supports append-only prompt revisions, local zero-leakage optimization, safe variable rendering, and extension privacy isolation', async () => {
    const dir = createTempDir();
    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();
    const desktopHeaders = { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' };

    try {
      // 1. Verify 5 built-in scenario templates exist
      const listRes = await fetch(`http://127.0.0.1:${port}/v1/prompts`, { headers: desktopHeaders });
      const { items: initialPrompts } = (await listRes.json()) as { items: Array<{ category: string }> };
      expect(initialPrompts.length).toBeGreaterThanOrEqual(5);

      // 2. Create a private desktop-only prompt (shared_with_extension: false)
      const createRes = await fetch(`http://127.0.0.1:${port}/v1/prompts`, {
        method: 'POST',
        headers: desktopHeaders,
        body: JSON.stringify({
          title: 'Private Architecture Secret Prompt',
          category: 'coding',
          shared_with_extension: false,
          content: 'Audit {{repo_name}} with token {{temp_secret_var}}',
        }),
      });
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as { id: string; latest_version: number; variables: string[] };
      expect(created.latest_version).toBe(1);
      expect(created.variables).toEqual(['repo_name', 'temp_secret_var']);

      // 3. Edit prompt -> creates append-only v2 while preserving v1
      const patchRes = await fetch(`http://127.0.0.1:${port}/v1/prompts/${created.id}`, {
        method: 'PATCH',
        headers: desktopHeaders,
        body: JSON.stringify({
          content: 'Audit {{repo_name}} v2 carefully with {{temp_secret_var}}',
          change_note: 'Add v2 instruction',
        }),
      });
      expect(patchRes.status).toBe(200);
      const v2 = (await patchRes.json()) as { latest_version: number };
      expect(v2.latest_version).toBe(2);

      const verRes = await fetch(`http://127.0.0.1:${port}/v1/prompts/${created.id}/versions`, {
        headers: desktopHeaders,
      });
      const { items: versions } = (await verRes.json()) as { items: Array<{ version: number }> };
      expect(versions.map((v) => v.version)).toEqual([2, 1]);

      // 4. Render prompt with sensitive variable -> verify rendered output AND verify secret is NOT persisted in SQLite
      const sensitiveValue = 'SUPER_SENSITIVE_TEMP_VALUE_998877';
      const renderRes = await fetch(`http://127.0.0.1:${port}/v1/prompts/${created.id}/render`, {
        method: 'POST',
        headers: desktopHeaders,
        body: JSON.stringify({ values: { repo_name: 'nexus-ai', temp_secret_var: sensitiveValue } }),
      });
      expect(renderRes.status).toBe(200);
      const renderData = (await renderRes.json()) as { rendered: string };
      expect(renderData.rendered).toContain(sensitiveValue);

      const rawDbBytes = fs.readFileSync(service.paths.dbFile, 'utf8');
      expect(rawDbBytes.includes(sensitiveValue)).toBe(false);

      // 5. Local deterministic optimizer for Claude family
      const optRes = await fetch(`http://127.0.0.1:${port}/v1/prompts/optimize`, {
        method: 'POST',
        headers: desktopHeaders,
        body: JSON.stringify({ draft: '检查这段 SQL 的慢查询风险', target_model_family: 'claude' }),
      });
      expect(optRes.status).toBe(200);
      const optData = (await optRes.json()) as { optimized: string; mode: string };
      expect(optData.mode).toBe('local_deterministic');
      expect(optData.optimized).toContain('<task>');
      expect(optData.optimized).toContain('{{input_context}}');

      // 6. Pair a browser extension client -> extension MUST NOT see private prompt!
      const pairReq = (await (
        await fetch(`http://127.0.0.1:${port}/v1/pairing`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'extension', name: 'Chrome Ext V0.4' }),
        })
      ).json()) as { pairing_id: string };

      await fetch(`http://127.0.0.1:${port}/v1/pairing/${pairReq.pairing_id}/decision`, {
        method: 'POST',
        headers: desktopHeaders,
        body: JSON.stringify({ decision: 'approve' }),
      });
      const claim = (await (
        await fetch(`http://127.0.0.1:${port}/v1/pairing/${pairReq.pairing_id}/claim`)
      ).json()) as { token: string };

      const extPromptsRes = await fetch(`http://127.0.0.1:${port}/v1/prompts`, {
        headers: { Authorization: `Bearer ${claim.token}` },
      });
      expect(extPromptsRes.status).toBe(200);
      const { items: extPrompts } = (await extPromptsRes.json()) as { items: Array<{ id: string }> };
      expect(extPrompts.some((p) => p.id === created.id)).toBe(false);

      const extRenderPrivate = await fetch(`http://127.0.0.1:${port}/v1/prompts/${created.id}/render`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${claim.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: {} }),
      });
      expect(extRenderPrivate.status).toBe(404);
    } finally {
      await service.stop();
    }
  });
});
