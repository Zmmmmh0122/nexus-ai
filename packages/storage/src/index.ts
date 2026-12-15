import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import {
  DEFAULT_DASHBOARD_CARDS,
  type ClientKind,
  type ClientRecord,
  type EventEnvelope,
  type EventType,
  type PairingRequestRecord,
  type Settings,
  type UpdateSettingsInput,
} from '@nexus-ai/contracts';

export const CURRENT_SCHEMA_VERSION = 1;

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'v0_1_foundation_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS system_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        version INTEGER NOT NULL DEFAULT 1,
        theme TEXT NOT NULL DEFAULT 'dark',
        locale TEXT NOT NULL DEFAULT 'zh-CN',
        timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
        dashboard_time_range TEXT NOT NULL DEFAULT '24h',
        dashboard_cards_json TEXT NOT NULL,
        privacy_redact_logs INTEGER NOT NULL DEFAULT 1,
        notifications_enabled INTEGER NOT NULL DEFAULT 1,
        auto_start_service INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS clients (
        client_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        browser TEXT,
        extension_origin TEXT,
        token_hash TEXT NOT NULL UNIQUE,
        scopes_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        last_seen_at TEXT
      );

      CREATE TABLE IF NOT EXISTS pairing_requests (
        pairing_id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        browser TEXT,
        extension_origin TEXT,
        requested_scopes_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        issued_client_id TEXT,
        issued_token_once TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS connections (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        source TEXT NOT NULL,
        account_label TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'disconnected',
        vault_ref TEXT,
        last_sync_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS event_log (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT NOT NULL UNIQUE,
        data_generation TEXT NOT NULL,
        type TEXT NOT NULL,
        schema_version INTEGER NOT NULL DEFAULT 1,
        occurred_at TEXT NOT NULL,
        subject_type TEXT NOT NULL,
        subject_id TEXT NOT NULL,
        correlation_id TEXT,
        payload_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_event_log_type ON event_log (type);

      CREATE TABLE IF NOT EXISTS idempotency_requests (
        client_id TEXT NOT NULL,
        route_key TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        request_hash TEXT NOT NULL,
        status_code INTEGER NOT NULL,
        response_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (client_id, route_key, idempotency_key)
      );

      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        occurred_at TEXT NOT NULL,
        actor_client_id TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        decision TEXT NOT NULL,
        request_id TEXT NOT NULL,
        details_json TEXT NOT NULL
      );
    `,
  },
];

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export class NexusStorage {
  public readonly db: DatabaseSync;
  public readonly dbPath: string;
  public readonly dataGeneration: string;
  public readonly walEnabled: boolean;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    const journalRow = this.db.prepare('PRAGMA journal_mode = WAL;').get() as { journal_mode?: string } | undefined;
    this.walEnabled = (journalRow?.journal_mode ?? '').toLowerCase() === 'wal';
    this.runMigrations();
    this.dataGeneration = this.ensureMeta('data_generation', `gen_${crypto.randomBytes(8).toString('hex')}`);
    this.ensureDefaultSettings();
  }

  private runMigrations(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);

    const appliedRows = this.db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>;
    const applied = new Set(appliedRows.map((r) => r.version));

    for (const m of MIGRATIONS) {
      if (applied.has(m.version)) continue;
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db.exec(m.sql);
        this.db
          .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .run(m.version, m.name, new Date().toISOString());
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  private ensureMeta(key: string, defaultValue: string): string {
    const existing = this.db.prepare('SELECT value FROM system_meta WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    if (existing) return existing.value;
    this.db.prepare('INSERT INTO system_meta (key, value) VALUES (?, ?)').run(key, defaultValue);
    return defaultValue;
  }

  private ensureDefaultSettings(): void {
    const existing = this.db.prepare('SELECT id FROM settings WHERE id = 1').get();
    if (existing) return;
    const now = new Date().toISOString();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
    this.db
      .prepare(
        `INSERT INTO settings (
          id, version, theme, locale, timezone, dashboard_time_range,
          dashboard_cards_json, privacy_redact_logs, notifications_enabled,
          auto_start_service, updated_at
        ) VALUES (1, 1, 'dark', 'zh-CN', ?, '24h', ?, 1, 1, 0, ?)`,
      )
      .run(tz, JSON.stringify(DEFAULT_DASHBOARD_CARDS), now);
  }

  public getSchemaVersion(): number {
    const row = this.db.prepare('SELECT MAX(version) as v FROM schema_migrations').get() as { v: number | null };
    return row?.v ?? 0;
  }

  public getLatestEventSequence(): number {
    const row = this.db.prepare('SELECT MAX(sequence) as seq FROM event_log').get() as { seq: number | null };
    return row?.seq ?? 0;
  }

  public inTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  public appendEvent(input: {
    type: EventType;
    subject: { type: string; id: string };
    correlation_id?: string;
    payload: Record<string, unknown>;
  }): EventEnvelope {
    const event_id = `evt_${crypto.randomBytes(8).toString('hex')}`;
    const occurred_at = new Date().toISOString();
    const info = this.db
      .prepare(
        `INSERT INTO event_log (
          event_id, data_generation, type, schema_version, occurred_at,
          subject_type, subject_id, correlation_id, payload_json
        ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)`,
      )
      .run(
        event_id,
        this.dataGeneration,
        input.type,
        occurred_at,
        input.subject.type,
        input.subject.id,
        input.correlation_id ?? null,
        JSON.stringify(input.payload),
      );

    return {
      event_id,
      sequence: Number(info.lastInsertRowid),
      data_generation: this.dataGeneration,
      type: input.type,
      schema_version: 1,
      occurred_at,
      subject: input.subject,
      ...(input.correlation_id ? { correlation_id: input.correlation_id } : {}),
      payload: input.payload,
    };
  }

  public listEventsSince(afterSequence: number, limit = 100): EventEnvelope[] {
    const rows = this.db
      .prepare(
        `SELECT sequence, event_id, data_generation, type, schema_version, occurred_at,
                subject_type, subject_id, correlation_id, payload_json
         FROM event_log
         WHERE sequence > ?
         ORDER BY sequence ASC
         LIMIT ?`,
      )
      .all(afterSequence, limit) as Array<{
      sequence: number;
      event_id: string;
      data_generation: string;
      type: EventType;
      schema_version: 1;
      occurred_at: string;
      subject_type: string;
      subject_id: string;
      correlation_id: string | null;
      payload_json: string;
    }>;

    return rows.map((r) => ({
      event_id: r.event_id,
      sequence: r.sequence,
      data_generation: r.data_generation,
      type: r.type,
      schema_version: 1,
      occurred_at: r.occurred_at,
      subject: { type: r.subject_type, id: r.subject_id },
      ...(r.correlation_id ? { correlation_id: r.correlation_id } : {}),
      payload: JSON.parse(r.payload_json) as Record<string, unknown>,
    }));
  }

  public listRecentEvents(limit = 20): EventEnvelope[] {
    const rows = this.db
      .prepare(
        `SELECT sequence, event_id, data_generation, type, schema_version, occurred_at,
                subject_type, subject_id, correlation_id, payload_json
         FROM event_log
         ORDER BY sequence DESC
         LIMIT ?`,
      )
      .all(limit) as Array<{
      sequence: number;
      event_id: string;
      data_generation: string;
      type: EventType;
      schema_version: 1;
      occurred_at: string;
      subject_type: string;
      subject_id: string;
      correlation_id: string | null;
      payload_json: string;
    }>;

    return rows.map((r) => ({
      event_id: r.event_id,
      sequence: r.sequence,
      data_generation: r.data_generation,
      type: r.type,
      schema_version: 1,
      occurred_at: r.occurred_at,
      subject: { type: r.subject_type, id: r.subject_id },
      ...(r.correlation_id ? { correlation_id: r.correlation_id } : {}),
      payload: JSON.parse(r.payload_json) as Record<string, unknown>,
    }));
  }

  public getSettings(): Settings {
    const row = this.db.prepare('SELECT * FROM settings WHERE id = 1').get() as {
      version: number;
      theme: 'dark' | 'light';
      locale: 'zh-CN' | 'en-US';
      timezone: string;
      dashboard_time_range: '24h' | '7d' | '30d';
      dashboard_cards_json: string;
      privacy_redact_logs: number;
      notifications_enabled: number;
      auto_start_service: number;
      updated_at: string;
    };
    return {
      version: row.version,
      theme: row.theme,
      locale: row.locale,
      timezone: row.timezone,
      dashboard_time_range: row.dashboard_time_range,
      dashboard_cards: JSON.parse(row.dashboard_cards_json),
      privacy_redact_logs: Boolean(row.privacy_redact_logs),
      notifications_enabled: Boolean(row.notifications_enabled),
      auto_start_service: Boolean(row.auto_start_service),
      updated_at: row.updated_at,
    };
  }

  public updateSettings(
    patch: UpdateSettingsInput,
    actorClientId: string,
    requestId: string,
  ): { settings: Settings; event: EventEnvelope } {
    return this.inTransaction(() => {
      const current = this.getSettings();
      if (patch.expected_version !== undefined && patch.expected_version !== current.version) {
        const err = new Error('SETTINGS_VERSION_CONFLICT');
        (err as Error & { code?: string }).code = 'VERSION_CONFLICT';
        throw err;
      }

      const next: Settings = {
        version: current.version + 1,
        theme: patch.theme ?? current.theme,
        locale: patch.locale ?? current.locale,
        timezone: patch.timezone ?? current.timezone,
        dashboard_time_range: patch.dashboard_time_range ?? current.dashboard_time_range,
        dashboard_cards: patch.dashboard_cards ?? current.dashboard_cards,
        privacy_redact_logs: patch.privacy_redact_logs ?? current.privacy_redact_logs,
        notifications_enabled: patch.notifications_enabled ?? current.notifications_enabled,
        auto_start_service: patch.auto_start_service ?? current.auto_start_service,
        updated_at: new Date().toISOString(),
      };

      this.db
        .prepare(
          `UPDATE settings
           SET version = ?, theme = ?, locale = ?, timezone = ?,
               dashboard_time_range = ?, dashboard_cards_json = ?,
               privacy_redact_logs = ?, notifications_enabled = ?,
               auto_start_service = ?, updated_at = ?
           WHERE id = 1`,
        )
        .run(
          next.version,
          next.theme,
          next.locale,
          next.timezone,
          next.dashboard_time_range,
          JSON.stringify(next.dashboard_cards),
          next.privacy_redact_logs ? 1 : 0,
          next.notifications_enabled ? 1 : 0,
          next.auto_start_service ? 1 : 0,
          next.updated_at,
        );

      const changedFields = Object.keys(patch).filter((k) => k !== 'expected_version');
      const event = this.appendEvent({
        type: 'settings.updated',
        subject: { type: 'settings', id: 'global' },
        correlation_id: requestId,
        payload: { version: next.version, changed_fields: changedFields },
      });

      this.recordAudit({
        actorClientId,
        action: 'settings.update',
        targetType: 'settings',
        targetId: 'global',
        decision: 'allow',
        requestId,
        details: { version: next.version, changed_fields: changedFields },
      });

      return { settings: next, event };
    });
  }

  public registerClient(input: {
    clientId?: string;
    kind: ClientKind;
    name: string;
    browser?: string | null;
    extensionOrigin?: string | null;
    scopes: string[];
    token?: string;
  }): { client: ClientRecord; token: string } {
    const client_id = input.clientId ?? `cli_${crypto.randomBytes(6).toString('hex')}`;
    const token = input.token ?? `nx_${crypto.randomBytes(24).toString('hex')}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO clients (
          client_id, kind, name, browser, extension_origin,
          token_hash, scopes_json, status, created_at, last_seen_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      )
      .run(
        client_id,
        input.kind,
        input.name,
        input.browser ?? null,
        input.extensionOrigin ?? null,
        hashToken(token),
        JSON.stringify(input.scopes),
        now,
        now,
      );

    return {
      token,
      client: {
        client_id,
        kind: input.kind,
        name: input.name,
        browser: input.browser ?? null,
        extension_origin: input.extensionOrigin ?? null,
        scopes: input.scopes,
        status: 'active',
        created_at: now,
        last_seen_at: now,
      },
    };
  }

  public rotateClientToken(clientId: string, token: string): void {
    this.db
      .prepare(`UPDATE clients SET token_hash = ?, status = 'active', last_seen_at = ? WHERE client_id = ?`)
      .run(hashToken(token), new Date().toISOString(), clientId);
  }

  public authenticateToken(token: string): ClientRecord | null {
    const hash = hashToken(token);
    const row = this.db
      .prepare(
        `SELECT client_id, kind, name, browser, extension_origin, scopes_json, status, created_at, last_seen_at
         FROM clients
         WHERE token_hash = ? AND status = 'active'`,
      )
      .get(hash) as
      | {
          client_id: string;
          kind: ClientKind;
          name: string;
          browser: string | null;
          extension_origin: string | null;
          scopes_json: string;
          status: 'active' | 'revoked';
          created_at: string;
          last_seen_at: string | null;
        }
      | undefined;
    if (!row) return null;

    const now = new Date().toISOString();
    this.db.prepare('UPDATE clients SET last_seen_at = ? WHERE client_id = ?').run(now, row.client_id);

    return {
      client_id: row.client_id,
      kind: row.kind,
      name: row.name,
      browser: row.browser,
      extension_origin: row.extension_origin,
      scopes: JSON.parse(row.scopes_json) as string[],
      status: row.status,
      created_at: row.created_at,
      last_seen_at: now,
    };
  }

  public listClients(): ClientRecord[] {
    const rows = this.db
      .prepare(
        `SELECT client_id, kind, name, browser, extension_origin, scopes_json, status, created_at, last_seen_at
         FROM clients
         ORDER BY created_at DESC`,
      )
      .all() as Array<{
      client_id: string;
      kind: ClientKind;
      name: string;
      browser: string | null;
      extension_origin: string | null;
      scopes_json: string;
      status: 'active' | 'revoked';
      created_at: string;
      last_seen_at: string | null;
    }>;

    return rows.map((row) => ({
      client_id: row.client_id,
      kind: row.kind,
      name: row.name,
      browser: row.browser,
      extension_origin: row.extension_origin,
      scopes: JSON.parse(row.scopes_json) as string[],
      status: row.status,
      created_at: row.created_at,
      last_seen_at: row.last_seen_at,
    }));
  }

  public revokeClient(clientId: string, actorClientId: string, requestId: string): EventEnvelope | null {
    return this.inTransaction(() => {
      const res = this.db
        .prepare(`UPDATE clients SET status = 'revoked' WHERE client_id = ? AND status = 'active'`)
        .run(clientId);
      if (Number(res.changes) === 0) return null;

      const event = this.appendEvent({
        type: 'client.revoked',
        subject: { type: 'client', id: clientId },
        correlation_id: requestId,
        payload: { client_id: clientId },
      });

      this.recordAudit({
        actorClientId,
        action: 'client.revoke',
        targetType: 'client',
        targetId: clientId,
        decision: 'allow',
        requestId,
        details: {},
      });

      return event;
    });
  }

  public createPairingRequest(input: {
    kind: ClientKind;
    name: string;
    browser?: string | null;
    extensionOrigin?: string | null;
    requestedScopes: string[];
  }): { pairing: PairingRequestRecord; event: EventEnvelope } {
    return this.inTransaction(() => {
      const pairing_id = `pair_${crypto.randomBytes(6).toString('hex')}`;
      const code = String(crypto.randomInt(100000, 999999));
      const now = new Date();
      const expires = new Date(now.getTime() + 5 * 60 * 1000);

      this.db
        .prepare(
          `INSERT INTO pairing_requests (
            pairing_id, code, kind, name, browser, extension_origin,
            requested_scopes_json, status, created_at, expires_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        )
        .run(
          pairing_id,
          code,
          input.kind,
          input.name,
          input.browser ?? null,
          input.extensionOrigin ?? null,
          JSON.stringify(input.requestedScopes),
          now.toISOString(),
          expires.toISOString(),
        );

      const pairing: PairingRequestRecord = {
        pairing_id,
        code,
        kind: input.kind,
        name: input.name,
        browser: input.browser ?? null,
        extension_origin: input.extensionOrigin ?? null,
        requested_scopes: input.requestedScopes,
        status: 'pending',
        created_at: now.toISOString(),
        expires_at: expires.toISOString(),
      };

      const event = this.appendEvent({
        type: 'pairing.requested',
        subject: { type: 'pairing', id: pairing_id },
        payload: { name: input.name, browser: input.browser ?? null, code },
      });

      return { pairing, event };
    });
  }

  public listPairingRequests(): PairingRequestRecord[] {
    const nowIso = new Date().toISOString();
    this.db
      .prepare(`UPDATE pairing_requests SET status = 'expired' WHERE status = 'pending' AND expires_at < ?`)
      .run(nowIso);

    const rows = this.db
      .prepare(
        `SELECT pairing_id, code, kind, name, browser, extension_origin,
                requested_scopes_json, status, created_at, expires_at
         FROM pairing_requests
         ORDER BY created_at DESC
         LIMIT 20`,
      )
      .all() as Array<{
      pairing_id: string;
      code: string;
      kind: ClientKind;
      name: string;
      browser: string | null;
      extension_origin: string | null;
      requested_scopes_json: string;
      status: 'pending' | 'approved' | 'rejected' | 'expired';
      created_at: string;
      expires_at: string;
    }>;

    return rows.map((r) => ({
      pairing_id: r.pairing_id,
      code: r.code,
      kind: r.kind,
      name: r.name,
      browser: r.browser,
      extension_origin: r.extension_origin,
      requested_scopes: JSON.parse(r.requested_scopes_json) as string[],
      status: r.status,
      created_at: r.created_at,
      expires_at: r.expires_at,
    }));
  }

  public decidePairing(
    pairingId: string,
    decision: 'approve' | 'reject',
    actorClientId: string,
    requestId: string,
  ): { status: 'approved' | 'rejected'; client?: ClientRecord; event: EventEnvelope } | null {
    return this.inTransaction(() => {
      const row = this.db
        .prepare('SELECT * FROM pairing_requests WHERE pairing_id = ?')
        .get(pairingId) as
        | {
            pairing_id: string;
            kind: ClientKind;
            name: string;
            browser: string | null;
            extension_origin: string | null;
            requested_scopes_json: string;
            status: string;
            expires_at: string;
          }
        | undefined;

      if (!row || row.status !== 'pending') return null;
      if (row.expires_at < new Date().toISOString()) {
        this.db.prepare(`UPDATE pairing_requests SET status = 'expired' WHERE pairing_id = ?`).run(pairingId);
        return null;
      }

      if (decision === 'reject') {
        this.db.prepare(`UPDATE pairing_requests SET status = 'rejected' WHERE pairing_id = ?`).run(pairingId);
        const event = this.appendEvent({
          type: 'notification.created',
          subject: { type: 'pairing', id: pairingId },
          correlation_id: requestId,
          payload: { message: `Pairing rejected for ${row.name}` },
        });
        this.recordAudit({
          actorClientId,
          action: 'pairing.reject',
          targetType: 'pairing',
          targetId: pairingId,
          decision: 'deny',
          requestId,
          details: {},
        });
        return { status: 'rejected', event };
      }

      const scopes = JSON.parse(row.requested_scopes_json) as string[];
      const { client, token } = this.registerClient({
        kind: row.kind,
        name: row.name,
        browser: row.browser,
        extensionOrigin: row.extension_origin,
        scopes,
      });

      this.db
        .prepare(
          `UPDATE pairing_requests
           SET status = 'approved', issued_client_id = ?, issued_token_once = ?
           WHERE pairing_id = ?`,
        )
        .run(client.client_id, token, pairingId);

      const event = this.appendEvent({
        type: 'client.paired',
        subject: { type: 'client', id: client.client_id },
        correlation_id: requestId,
        payload: { client_id: client.client_id, name: client.name, browser: client.browser },
      });

      this.recordAudit({
        actorClientId,
        action: 'pairing.approve',
        targetType: 'client',
        targetId: client.client_id,
        decision: 'allow',
        requestId,
        details: { pairing_id: pairingId, scopes },
      });

      return { status: 'approved', client, event };
    });
  }

  public claimPairingToken(pairingId: string): { status: string; client_id?: string; token?: string } | null {
    return this.inTransaction(() => {
      const row = this.db
        .prepare('SELECT status, issued_client_id, issued_token_once FROM pairing_requests WHERE pairing_id = ?')
        .get(pairingId) as
        | { status: string; issued_client_id: string | null; issued_token_once: string | null }
        | undefined;
      if (!row) return null;
      if (row.status === 'approved' && row.issued_token_once && row.issued_client_id) {
        this.db.prepare('UPDATE pairing_requests SET issued_token_once = NULL WHERE pairing_id = ?').run(pairingId);
        return { status: 'approved', client_id: row.issued_client_id, token: row.issued_token_once };
      }
      return { status: row.status };
    });
  }

  public listConnections(): Array<{
    id: string;
    provider: string;
    source: string;
    status: 'connected' | 'needs_auth' | 'degraded' | 'disconnected';
    last_sync_at: string | null;
  }> {
    return this.db
      .prepare('SELECT id, provider, source, status, last_sync_at FROM connections ORDER BY created_at DESC')
      .all() as Array<{
      id: string;
      provider: string;
      source: string;
      status: 'connected' | 'needs_auth' | 'degraded' | 'disconnected';
      last_sync_at: string | null;
    }>;
  }

  public checkIdempotency(
    clientId: string,
    routeKey: string,
    idempotencyKey: string,
    requestHash: string,
  ): { hit: 'none' } | { hit: 'conflict' } | { hit: 'replay'; statusCode: number; body: unknown } {
    const row = this.db
      .prepare(
        `SELECT request_hash, status_code, response_json
         FROM idempotency_requests
         WHERE client_id = ? AND route_key = ? AND idempotency_key = ?`,
      )
      .get(clientId, routeKey, idempotencyKey) as
      | { request_hash: string; status_code: number; response_json: string }
      | undefined;

    if (!row) return { hit: 'none' };
    if (row.request_hash !== requestHash) return { hit: 'conflict' };
    return { hit: 'replay', statusCode: row.status_code, body: JSON.parse(row.response_json) };
  }

  public saveIdempotency(
    clientId: string,
    routeKey: string,
    idempotencyKey: string,
    requestHash: string,
    statusCode: number,
    body: unknown,
  ): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO idempotency_requests (
          client_id, route_key, idempotency_key, request_hash, status_code, response_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(clientId, routeKey, idempotencyKey, requestHash, statusCode, JSON.stringify(body), new Date().toISOString());
  }

  public recordAudit(input: {
    actorClientId: string;
    action: string;
    targetType: string;
    targetId: string;
    decision: 'allow' | 'deny';
    requestId: string;
    details: Record<string, unknown>;
  }): void {
    this.db
      .prepare(
        `INSERT INTO audit_log (
          occurred_at, actor_client_id, action, target_type, target_id, decision, request_id, details_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        new Date().toISOString(),
        input.actorClientId,
        input.action,
        input.targetType,
        input.targetId,
        input.decision,
        input.requestId,
        JSON.stringify(input.details),
      );
  }

  public async createOnlineBackup(backupDir: string): Promise<{ path: string; size_bytes: number; created_at: string }> {
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const targetPath = path.join(backupDir, `nexus-backup-${stamp}.sqlite`);
    await backup(this.db, targetPath);
    const stat = fs.statSync(targetPath);
    return { path: targetPath, size_bytes: stat.size, created_at: new Date().toISOString() };
  }

  public close(): void {
    this.db.close();
  }
}
