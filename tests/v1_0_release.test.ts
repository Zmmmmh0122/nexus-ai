import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_VERSION, ConfigurationSchema, type OverviewSnapshot } from '@nexus-ai/contracts';
import { NexusService } from '../apps/service/src/server.js';

const fixtures: { dir: string; service: NexusService }[] = [];
afterEach(async () => {
  for (const { dir, service } of fixtures.splice(0)) {
    await service.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

async function start() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-v1-'));
  const service = new NexusService({ dataDir: dir, port: 0 });
  fixtures.push({ dir, service });
  const { port, desktopToken } = await service.start();
  const request = (route: string, body?: unknown, key?: string, token = desktopToken) =>
    fetch('http://127.0.0.1:' + port + '/v1/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token,
        ...(key ? { 'Idempotency-Key': key } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const snapshot = async () => ConfigurationSchema.parse(await (await request('export', {})).json());
  return { dir, service, request, snapshot, store: service.storage };
}

async function seedLedger({ request }: Awaited<ReturnType<typeof start>>) {
  const fact = { provider: 'openai', source: 'chatgpt', connection_id: 'conn_test', account_id: 'acct_test',
    model: 'gpt-6', source_record_id: 'req_test', timestamp: new Date().toISOString(),
    input_tokens: 101, output_tokens: 2, measurement: 'reported' };
  expect(await (await request('usage/import', { records: [fact] })).json()).toMatchObject({ inserted: 1 });
  expect((await request('charges', {
    provider: 'openai', charge_type: 'subscription', amount: '20.00', currency: 'USD', source_record_id: 'test',
  })).ok).toBe(true);
}

function ledger({ store }: Awaited<ReturnType<typeof start>>) {
  return ['usage_facts', 'charges'].map((table) => store.db.prepare('SELECT * FROM ' + table).all());
}

describe('V1.0 release', () => {
  it('serves the release version and all eight module entry points', async () => {
    const { request } = await start();
    expect(APP_VERSION).toBe('1.0.0');
    expect(await (await request('health')).json()).toMatchObject({ status: 'healthy', app_version: APP_VERSION });
    const data = await (await request('overview')).json() as OverviewSnapshot;
    expect(data.modules.map((m) => m.id).sort()).toEqual(
      ['agents', 'automations', 'models', 'overview', 'prompts', 'settings', 'usage', 'workspaces']);
    expect(data.modules.every((m) => m.status === 'implemented')).toBe(true);
    for (const route of ['usage/telemetry', 'agents', 'models', 'prompts', 'workspaces', 'automations/rules', 'settings']) {
      expect((await request(route)).status, route).toBe(200);
    }
  });

  it('restores four configuration sections across databases once, preserving prices, prompt history and the local ledger', async () => {
    const a = await start();
    const b = await start();
    await seedLedger(b);
    const before = ledger(b);
    a.store.updateSettings({ theme: 'light', locale: 'en-US' }, 'test', 'test');
    expect((await a.request('models', { provider: 'custom', model_id: 'test-one', display_name: 'Test',
      input_per_1m: 3.25, output_per_1m: 7 })).ok).toBe(true);
    await a.request('prompts', { title: 'Local', content: 'Read {{file}}', shared_with_extension: true });
    await b.request('prompts', { title: 'Local', content: 'Old', shared_with_extension: false });
    await a.request('prompts', { title: 'Extra', content: 'Hello' });
    await a.request('automations/rules', { name: 'Task', trigger_kind: 'schedule_daily',
      trigger_config: { daily_time: '15:45' }, action_kind: 'dispatch_agent_task', action_config: { goal: 'Review' } });
    const data = await a.snapshot();
    expect(data.models_catalog).toHaveLength(1);
    expect(Object.keys(data).sort()).toEqual(['app_version', 'automation_rules', 'exported_at', 'format_version',
      'models_catalog', 'prompts', 'schema_version', 'settings']);
    expect(await (await b.request('import', data)).json()).toEqual(
      { settings_changed: true, models_changed: 1, prompts_changed: 2, rules_changed: 1 });
    const current = b.store.listPrompts().find((p) => p.title === 'Local')!;
    expect(current).toMatchObject({ latest_version: 2, variables: ['file'], shared_with_extension: false });
    expect(b.store.listPrompts().find((p) => p.title === 'Extra')?.shared_with_extension).toBe(false);
    expect(b.store.listAutomationRules().find((r) => r.name === 'Task')).toMatchObject({ enabled: false, require_approval: true });
    expect(b.store.getSettings().theme).toBe('light');
    expect((await b.snapshot()).models_catalog).toEqual(data.models_catalog);
    const state = () => [b.store.getSettings(), b.store.listPromptVersions(current.id), b.store.listAutomationRules(),
      b.store.db.prepare('SELECT * FROM price_versions').all(), b.store.getLatestEventSequence()];
    const first = state();
    expect(await (await b.request('import', data)).json()).toEqual(
      { settings_changed: false, models_changed: 0, prompts_changed: 0, rules_changed: 0 });
    expect(state()).toEqual(first);
    expect(ledger(b)).toEqual(before);
  });

  it('replays the original response without reversing later edits and binds a retry key to the snapshot', async () => {
    const { request, store, snapshot } = await start();
    const data = await snapshot();
    data.settings.locale = 'en-US';
    data.settings.privacy_redact_logs = false;
    const result = await (await request('import', data, 'restore-1')).json();
    expect(result).toMatchObject({ settings_changed: true });
    expect(store.getSettings()).toMatchObject({ locale: 'en-US', privacy_redact_logs: true });
    store.updateSettings({ locale: 'zh-CN' }, 'test', 'local-edit');
    const after = store.getSettings();
    expect(await (await request('import', data, 'restore-1')).json()).toEqual(result);
    data.settings.theme = 'light';
    expect((await request('import', data, 'restore-1')).status).toBe(409);
    expect(store.getSettings()).toEqual(after);
  });

  it('merges a custom model by vendor/name and updates rules without duplicating price history or resetting on replay', async () => {
    const { request, store, snapshot } = await start();
    await request('models', { provider: 'custom', model_id: 'test', display_name: 'Test', input_per_1m: 1, output_per_1m: 3 });
    const data = await snapshot();
    const model = data.models_catalog[0]!;
    const localId = model.id;
    model.id = 'mdl_remote';
    model.input_per_1m = 2;
    const daily = data.automation_rules.find((r) => r.trigger_kind === 'schedule_daily')!;
    daily.trigger_config.daily_time = '16:08';
    const count = () => store.db.prepare("SELECT COUNT(*) AS n FROM price_versions WHERE provider = 'custom'").get()?.n;
    expect(count()).toBe(1);
    expect(await (await request('import', data)).json()).toMatchObject({ models_changed: 1, rules_changed: 1 });
    expect((await snapshot()).models_catalog).toMatchObject([{ id: localId, input_per_1m: 2 }]);
    const rule = store.getAutomationRule(daily.id);
    expect(rule?.trigger_config).toEqual({ daily_time: '16:08' });
    expect(await (await request('import', data)).json()).toMatchObject({ models_changed: 0, rules_changed: 0 });
    expect(store.getAutomationRule(daily.id)).toEqual(rule);
    expect(count()).toBe(2);
  });

  it('reads V0.5 snapshots without adopting client, connection, workspace or event state', async () => {
    const { request, store } = await start();
    const legacy = { app_version: '0.5.0', schema_version: 7, exported_at: new Date().toISOString(),
      settings: { ...store.getSettings(), locale: 'en-US', version: 500 },
      prompts: store.listPrompts(), automation_rules: store.listAutomationRules(),
      connections: [{ id: 'foreign' }], clients: [{ kind: 'desktop' }], recent_events: [], workspaces: [{ id: 'foreign' }] };
    expect((await request('import', legacy)).status).toBe(200);
    expect(store.getSettings().version).toBeLessThan(500);
    expect(store.getSettings().locale).toBe('en-US');
    expect(store.listClients()).toHaveLength(1);
    expect(store.listConnections()).toHaveLength(0);
    expect(store.listWorkspaces()).toHaveLength(0);
  });

  it('rejects unsafe fields, credential text, malformed files and untrusted clients before writing', async () => {
    const { request, snapshot, store, dir } = await start();
    const data = await snapshot();
    const secret = 'sk-rejected-example-secret';
    for (const route of ['import', 'cleanup', 'export']) expect((await request(route, {}, undefined, 'invalid')).status).toBe(401);
    expect((await request('pairing', { kind: 'extension', name: 'Test', requested_scopes: ['configuration.import'] })).status).toBe(422);
    const original = store.getSettings();
    data.settings.theme = 'light';
    for (const invalid of [
      { ...data, api_key: secret }, { ...data, schema_version: 99 },
      { ...data, prompts: [{ ...data.prompts[0], content: 'Key ' + secret }] },
      { ...data, automation_rules: [{ ...data.automation_rules[0], action_config: { token: secret } }] },
      { ...data, settings: { ...data.settings, dashboard_cards: [{ id: 'test', order: 0, visible: true, password: secret }] } },
    ]) expect((await request('import', invalid)).status).toBe(422);
    expect((await request('import', '{' + secret)).status).toBe(400);
    expect(store.getSettings()).toEqual(original);
    expect(fs.readFileSync(path.join(dir, 'logs', 'service.jsonl'), 'utf8')).not.toContain(secret);
    await request('prompts', { title: 'Unsafe', content: secret });
    expect((await request('export', {})).status).toBe(422);
  });

  it('issues a token only once, denies privileged operations to extensions and respects expiry and revocation', async () => {
    const { request, store } = await start();
    const approve = async () => {
      const { pairing_id: id } = await (await request('pairing', { name: 'Browser', kind: 'extension' })).json();
      const { client } = await (await request('pairing/' + id + '/decision', { decision: 'approve' })).json();
      const row = store.db.prepare('SELECT issued_token_once FROM pairing_requests WHERE pairing_id = ?').get(id);
      expect(row?.issued_token_once).toBe('pending');
      return { id, client, claim: async () => (await request('pairing/' + id + '/claim')).json() };
    };
    const first = await approve();
    const { token } = await first.claim();
    expect(token).toBeTruthy();
    expect(await first.claim()).not.toHaveProperty('token');
    for (const route of ['export', 'import', 'cleanup']) {
      expect((await request(route, { confirm: true }, undefined, token)).status).toBe(403);
    }
    const second = await approve();
    await request('clients/' + second.client.client_id + '/revoke', {});
    expect(await second.claim()).toEqual({ status: 'revoked' });
    const third = await approve();
    store.db.prepare('UPDATE pairing_requests SET expires_at = ? WHERE pairing_id = ?').run('2000-01-01T00:00:00.000Z', third.id);
    expect(await third.claim()).toEqual({ status: 'expired' });
  });

  it('rolls back settings and events when a later model would overwrite a built-in', async () => {
    const { snapshot, request, store } = await start();
    const data = await snapshot();
    const { historical_requests, historical_tokens, provider_connected, is_custom, updated_at, ...builtIn } =
      store.listModelsCatalog().find((m) => !m.is_custom)!;
    data.models_catalog.push({ ...builtIn, input_per_1m: 0 });
    const original = store.getSettings();
    const cursor = store.getLatestEventSequence();
    data.settings.theme = 'light';
    expect((await request('import', data)).status).toBe(409);
    expect(store.getSettings()).toEqual(original);
    expect(store.getLatestEventSequence()).toBe(cursor);
  });

  it('requires confirmation and prunes only read notifications and logs older than 30 days, even on retry', async () => {
    const ctx = await start();
    const { dir, request, store } = ctx;
    await seedLedger(ctx);
    const before = ledger(ctx);
    const project = fs.mkdtempSync(path.join(dir, 'workspace-'));
    const source = path.join(project, 'README.md');
    fs.writeFileSync(source, 'keep', { flag: 'wx' });
    expect((await request('workspaces', {
      name: 'Read-only test', root_path: project, scaffold_missing_docs: false,
    })).status).toBe(201);
    const workspaces = store.listWorkspaces();
    const notify = () => store.createNotification({ severity: 'info', category: 'system', title: 'A', body: 'B' }).notification;
    store.markNotificationRead(notify().id);
    const unread = notify();
    store.appendRunLog('run', 'stdout', 'old');
    store.db.prepare('UPDATE run_logs SET occurred_at = ?').run(new Date(Date.now() - 31 * 86400_000).toISOString());
    store.appendRunLog('run', 'stdout', 'new');
    for (const body of [{}, { confirm: false }, { confirm: true, table: 'charges' }]) {
      expect((await request('cleanup', body)).status).toBe(422);
    }
    expect(store.listNotifications()).toHaveLength(2);
    const clean = async () => (await request('cleanup', { confirm: true }, 'retry-1')).json();
    const result = await clean();
    expect(result).toMatchObject({ read_notifications_deleted: 1, run_logs_deleted: 1 });
    expect(store.listNotifications()).toEqual([unread]);
    store.markNotificationRead(unread.id);
    expect(await clean()).toEqual(result);
    expect(store.listNotifications()).toHaveLength(1);
    expect(store.listRunLogs('run').map((l) => l.content)).toEqual(['new']);
    expect(ledger(ctx)).toEqual(before);
    expect(store.listWorkspaces()).toEqual(workspaces);
    expect(fs.readFileSync(source, 'utf8')).toBe('keep');
  });
  it('only records supported browser origins and valid percentages as observed usage', async () => {
    const { request } = await start();
    const url = 'https://chatgpt.com/settings?private=ignored';
    for (const page_url of ['https://unknown.test', 'https://chatgpt.com.example.org', 'bad', 'http://claude.ai']) {
      expect((await request('observations', { page_url, percent_used: 34 })).status).toBe(422);
    }
    for (const percent_used of [null, '30', -1, 100.1]) {
      expect((await request('observations', { page_url: url, percent_used })).status).toBe(422);
    }
    const res = await request('observations', { page_url: url, percent_used: 34 });
    expect(res.status).toBe(201);
    const snapshot = await res.json();
    expect(snapshot).toMatchObject({ provider: 'openai', percent_used: 34, remaining_value: 66, measurement: 'observed' });
    expect(JSON.stringify(snapshot)).not.toContain('private=ignored');
  });

});
