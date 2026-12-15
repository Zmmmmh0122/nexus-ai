import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { NexusService } from '../apps/service/src/server.js';
import { redactValue } from '../apps/service/src/logger.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-ai-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Nexus AI V0.1 Foundation', () => {
  it('A01: fresh startup returns honest unknown metrics with zero fake data and WAL enabled', async () => {
    const dir = createTempDir();
    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();

    try {
      const res = await fetch(`http://127.0.0.1:${port}/v1/overview`, {
        headers: { Authorization: `Bearer ${desktopToken}` },
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as {
        service: { sqlite_wal: boolean; schema_version: number };
        connections: { total: number };
        metrics: {
          today_tokens: { value: number | null; measurement: string };
          today_api_cost: { value: number | null; measurement: string };
          active_agents: { value: number; measurement: string };
        };
      };
      expect(data.service.sqlite_wal).toBe(true);
      expect(data.service.schema_version).toBeGreaterThanOrEqual(2);
      expect(data.connections.total).toBe(0);
      expect(data.metrics.today_tokens.value).toBeNull();
      expect(data.metrics.today_tokens.measurement).toBe('unknown');
      expect(data.metrics.today_api_cost.value).toBeNull();
      expect(data.metrics.active_agents.value).toBe(0);
      expect(data.metrics.active_agents.measurement).toBe('reported');
    } finally {
      await service.stop();
    }
  });

  it('enforces local authentication, origin blocking, and log redaction', async () => {
    const dir = createTempDir();
    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();

    try {
      const unauth = await fetch(`http://127.0.0.1:${port}/v1/settings`);
      expect(unauth.status).toBe(401);

      const badOrigin = await fetch(`http://127.0.0.1:${port}/v1/settings`, {
        headers: {
          Authorization: `Bearer ${desktopToken}`,
          Origin: 'https://evil.example.com',
        },
      });
      expect(badOrigin.status).toBe(403);

      const redacted = redactValue({ apiKey: 'sk-12345', token: 'nx_secret', safe: 'ok' }, true) as Record<
        string,
        unknown
      >;
      expect(redacted.apiKey).toBe('[REDACTED]');
      expect(redacted.token).toBe('[REDACTED]');
      expect(redacted.safe).toBe('ok');
    } finally {
      await service.stop();
    }
  });

  it('persists settings across service restart, enforces idempotency & version conflict, and creates online backup', async () => {
    const dir = createTempDir();
    const fixedToken = 'nx_desktop_restart_test_token';
    const service1 = new NexusService({ dataDir: dir, port: 0, desktopBootstrapToken: fixedToken });
    const info1 = await service1.start();

    try {
      const patchRes = await fetch(`http://127.0.0.1:${info1.port}/v1/settings`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${fixedToken}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'idem-settings-1',
        },
        body: JSON.stringify({ expected_version: 1, theme: 'light', locale: 'en-US', dashboard_time_range: '7d' }),
      });
      expect(patchRes.status).toBe(200);
      const updated = (await patchRes.json()) as { version: number; theme: string; locale: string };
      expect(updated.version).toBe(2);
      expect(updated.theme).toBe('light');

      // Idempotent replay
      const replayRes = await fetch(`http://127.0.0.1:${info1.port}/v1/settings`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${fixedToken}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'idem-settings-1',
        },
        body: JSON.stringify({ expected_version: 1, theme: 'light', locale: 'en-US', dashboard_time_range: '7d' }),
      });
      expect(replayRes.status).toBe(200);

      // Idempotency conflict with different body
      const conflictRes = await fetch(`http://127.0.0.1:${info1.port}/v1/settings`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${fixedToken}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'idem-settings-1',
        },
        body: JSON.stringify({ expected_version: 2, theme: 'dark' }),
      });
      expect(conflictRes.status).toBe(409);

      // Online SQLite backup
      const backupRes = await fetch(`http://127.0.0.1:${info1.port}/v1/backup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${fixedToken}` },
      });
      expect(backupRes.status).toBe(201);
      const backupData = (await backupRes.json()) as { path: string; size_bytes: number };
      expect(fs.existsSync(backupData.path)).toBe(true);
      expect(backupData.size_bytes).toBeGreaterThan(0);
    } finally {
      await service1.stop();
    }

    // Restart service against same data dir and verify persistence
    const service2 = new NexusService({ dataDir: dir, port: 0, desktopBootstrapToken: fixedToken });
    const info2 = await service2.start();
    try {
      const getRes = await fetch(`http://127.0.0.1:${info2.port}/v1/settings`, {
        headers: { Authorization: `Bearer ${fixedToken}` },
      });
      expect(getRes.status).toBe(200);
      const persisted = (await getRes.json()) as { version: number; theme: string; locale: string; dashboard_time_range: string };
      expect(persisted.version).toBe(2);
      expect(persisted.theme).toBe('light');
      expect(persisted.locale).toBe('en-US');
      expect(persisted.dashboard_time_range).toBe('7d');
    } finally {
      await service2.stop();
    }
  });

  it('A06 & A09: supports extension pairing, token claim, revocation, and WebSocket event streaming', async () => {
    const dir = createTempDir();
    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();

    try {
      // Connect WS and listen for live events
      const receivedEvents: Array<{ kind: string; data?: { type: string } }> = [];
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events?after=0`, {
        headers: { Authorization: `Bearer ${desktopToken}` },
      });
      await new Promise<void>((resolve) => {
        ws.on('message', (raw) => {
          const msg = JSON.parse(String(raw)) as { kind: string; data?: { type: string } };
          receivedEvents.push(msg);
          if (msg.kind === 'ready') resolve();
        });
      });

      // 1. Extension initiates pairing
      const pairRes = await fetch(`http://127.0.0.1:${port}/v1/pairing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'extension',
          name: 'Nexus Edge Extension',
          browser: 'Edge',
          extension_origin: 'chrome-extension://abcdef',
        }),
      });
      expect(pairRes.status).toBe(201);
      const pairReq = (await pairRes.json()) as { pairing_id: string; code: string };
      expect(pairReq.code).toMatch(/^\d{6}$/);

      // 2. Desktop approves pairing
      const approveRes = await fetch(`http://127.0.0.1:${port}/v1/pairing/${pairReq.pairing_id}/decision`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'approve' }),
      });
      expect(approveRes.status).toBe(200);

      // 3. Extension claims one-time token
      const claimRes = await fetch(`http://127.0.0.1:${port}/v1/pairing/${pairReq.pairing_id}/claim`);
      expect(claimRes.status).toBe(200);
      const claim = (await claimRes.json()) as { status: string; client_id: string; token: string };
      expect(claim.status).toBe('approved');
      expect(claim.token).toBeTruthy();

      // 4. Extension accesses overview with its scoped token
      const extOverview = await fetch(`http://127.0.0.1:${port}/v1/overview`, {
        headers: { Authorization: `Bearer ${claim.token}` },
      });
      expect(extOverview.status).toBe(200);

      // 5. Desktop revokes extension client
      const revokeRes = await fetch(`http://127.0.0.1:${port}/v1/clients/${claim.client_id}/revoke`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${desktopToken}` },
      });
      expect(revokeRes.status).toBe(200);

      // 6. Revoked extension token is immediately rejected
      const afterRevoke = await fetch(`http://127.0.0.1:${port}/v1/overview`, {
        headers: { Authorization: `Bearer ${claim.token}` },
      });
      expect(afterRevoke.status).toBe(401);

      // Verify WS received live events
      await new Promise((r) => setTimeout(r, 100));
      const eventTypes = receivedEvents.filter((m) => m.kind === 'event').map((m) => m.data?.type);
      expect(eventTypes).toContain('service.started');
      expect(eventTypes).toContain('pairing.requested');
      expect(eventTypes).toContain('client.paired');
      expect(eventTypes).toContain('client.revoked');

      ws.close();
    } finally {
      await service.stop();
    }
  });

  it('verifies Antigravity Workspace Rules and project memory files are properly configured', () => {
    const root = path.resolve(process.cwd());
    const rulePath = path.join(root, '.agents', 'rules', 'long-term-development.md');
    expect(fs.existsSync(rulePath)).toBe(true);
    const ruleContent = fs.readFileSync(rulePath, 'utf8');
    expect(Buffer.byteLength(ruleContent, 'utf8')).toBeLessThan(24000);
    expect(ruleContent).toContain('trigger: always_on');
    expect(ruleContent).toContain('HANDOFF.md');

    for (const file of ['PROJECT.md', 'ARCHITECTURE.md', 'TASKS.md', 'CHANGELOG.md', 'DECISIONS.md', 'AGENTS.md']) {
      expect(fs.existsSync(path.join(root, file))).toBe(true);
    }
  });
});
