import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import {
  DEFAULT_DASHBOARD_CARDS,
  type AgentCapabilities,
  type AgentDriverType,
  type AgentRecord,
  type AgentStatus,
  type ApprovalRecord,
  type ArtifactRecord,
  type ChargeRecord,
  type ClientKind,
  type ClientRecord,
  type ConnectionCapabilities,
  type ConnectionRecord,
  type CreateChargeInput,
  type CreateQuotaSnapshotInput,
  type CurrencyCostSummary,
  type EventEnvelope,
  type EventType,
  type Measurement,
  type PairingRequestRecord,
  type PriceVersion,
  type ProviderId,
  type QuotaSnapshotRecord,
  type RunLogChunk,
  type RunRecord,
  type RunStatus,
  type Settings,
  type TaskPriority,
  type TaskRecord,
  type TaskStatus,
  type TimeRange,
  type TokenSemantics,
  type UpdateSettingsInput,
  type UsageFactInput,
  type UsageSummary,
} from '@nexus-ai/contracts';

export const CURRENT_SCHEMA_VERSION = 3;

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
  {
    version: 2,
    name: 'v0_2_usage_intelligence',
    sql: `
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        label TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'USD',
        created_at TEXT NOT NULL
      );

      ALTER TABLE connections ADD COLUMN account_id TEXT NOT NULL DEFAULT 'acct_default';
      ALTER TABLE connections ADD COLUMN endpoint_url TEXT;
      ALTER TABLE connections ADD COLUMN local_path TEXT;
      ALTER TABLE connections ADD COLUMN capabilities_json TEXT NOT NULL DEFAULT '{"usage":"unknown","cost":"unknown","quota":"unknown","models":"unknown"}';
      ALTER TABLE connections ADD COLUMN last_error TEXT;

      CREATE TABLE IF NOT EXISTS usage_facts (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        source TEXT NOT NULL,
        source_kind TEXT NOT NULL,
        connection_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        workspace_id TEXT,
        run_id TEXT,
        model TEXT NOT NULL,
        source_record_id TEXT NOT NULL,
        granularity TEXT NOT NULL DEFAULT 'request',
        timestamp TEXT NOT NULL,
        observed_at TEXT NOT NULL,
        input_tokens INTEGER,
        output_tokens INTEGER,
        cache_tokens INTEGER,
        reasoning_tokens INTEGER,
        token_semantics_json TEXT NOT NULL,
        cost_micros INTEGER,
        currency TEXT,
        measurement TEXT NOT NULL,
        coverage TEXT NOT NULL,
        parser_version TEXT NOT NULL,
        UNIQUE (connection_id, source, source_record_id)
      );

      CREATE INDEX IF NOT EXISTS idx_usage_facts_ts ON usage_facts (timestamp);
      CREATE INDEX IF NOT EXISTS idx_usage_facts_provider ON usage_facts (provider, model);

      CREATE TABLE IF NOT EXISTS charges (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        charge_type TEXT NOT NULL,
        amount_micros INTEGER NOT NULL,
        currency TEXT NOT NULL,
        booked_at TEXT NOT NULL,
        period_start TEXT,
        period_end TEXT,
        source_record_id TEXT NOT NULL,
        measurement TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (account_id, source_record_id)
      );

      CREATE INDEX IF NOT EXISTS idx_charges_booked ON charges (booked_at, currency);

      CREATE TABLE IF NOT EXISTS quota_snapshots (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        quota_scope TEXT NOT NULL,
        window_id TEXT NOT NULL,
        window_type TEXT NOT NULL,
        unit TEXT NOT NULL,
        limit_value REAL,
        used_value REAL,
        remaining_value REAL,
        percent_used REAL,
        reset_at TEXT,
        observed_at TEXT NOT NULL,
        measurement TEXT NOT NULL,
        source_label TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_quota_lookup ON quota_snapshots (account_id, quota_scope, window_id, observed_at);

      CREATE TABLE IF NOT EXISTS price_versions (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'USD',
        input_per_1m REAL NOT NULL,
        output_per_1m REAL NOT NULL,
        cache_read_per_1m REAL,
        effective_from TEXT NOT NULL,
        source_label TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_price_lookup ON price_versions (provider, model, effective_from);
    `,
  },
  {
    version: 3,
    name: 'v0_3_agent_management',
    sql: `
      CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        driver_type TEXT NOT NULL,
        executable TEXT NOT NULL,
        resolved_path TEXT,
        args_template_json TEXT NOT NULL DEFAULT '[]',
        version TEXT,
        working_dir TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'missing_binary',
        capabilities_json TEXT NOT NULL,
        require_approval INTEGER NOT NULL DEFAULT 1,
        last_probed_at TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        revision INTEGER NOT NULL DEFAULT 1,
        title TEXT NOT NULL,
        goal TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        working_dir TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT 'normal',
        status TEXT NOT NULL DEFAULT 'draft',
        require_approval INTEGER NOT NULL DEFAULT 1,
        blocked_reason TEXT,
        latest_run_id TEXT,
        operation_digest TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS task_edges (
        task_id TEXT NOT NULL,
        depends_on_task_id TEXT NOT NULL,
        PRIMARY KEY (task_id, depends_on_task_id)
      );

      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        task_revision INTEGER NOT NULL,
        attempt INTEGER NOT NULL,
        agent_id TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        status TEXT NOT NULL,
        pid INTEGER,
        operation_digest TEXT NOT NULL,
        handoff_context TEXT,
        exit_code INTEGER,
        error_message TEXT,
        started_at TEXT,
        finished_at TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (task_id, attempt)
      );

      CREATE INDEX IF NOT EXISTS idx_runs_status ON runs (status, created_at);

      CREATE TABLE IF NOT EXISTS run_logs (
        offset INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT NOT NULL,
        stream TEXT NOT NULL,
        content TEXT NOT NULL,
        occurred_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_run_logs_run ON run_logs (run_id, offset);

      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        run_id TEXT NOT NULL,
        name TEXT NOT NULL,
        media_type TEXT NOT NULL,
        content TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_artifacts_task ON artifacts (task_id, created_at);

      CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        task_revision INTEGER NOT NULL,
        agent_id TEXT NOT NULL,
        operation_digest TEXT NOT NULL,
        summary TEXT NOT NULL,
        working_dir TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        decided_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_approvals_task ON approvals (task_id, status);
    `,
  },
];

const DEFAULT_PRICES: Array<Omit<PriceVersion, 'id'>> = [
  { provider: 'openai', model: 'gpt-4o', currency: 'USD', input_per_1m: 2.5, output_per_1m: 10.0, cache_read_per_1m: 1.25, effective_from: '2025-01-01T00:00:00Z', source_label: 'OpenAI Public Pricing' },
  { provider: 'openai', model: 'gpt-4o-mini', currency: 'USD', input_per_1m: 0.15, output_per_1m: 0.6, cache_read_per_1m: 0.075, effective_from: '2025-01-01T00:00:00Z', source_label: 'OpenAI Public Pricing' },
  { provider: 'openai', model: 'gpt-4.1', currency: 'USD', input_per_1m: 2.0, output_per_1m: 8.0, cache_read_per_1m: 0.5, effective_from: '2025-04-01T00:00:00Z', source_label: 'OpenAI Public Pricing' },
  { provider: 'openai', model: 'o3', currency: 'USD', input_per_1m: 2.0, output_per_1m: 8.0, cache_read_per_1m: 0.5, effective_from: '2025-04-01T00:00:00Z', source_label: 'OpenAI Public Pricing' },
  { provider: 'anthropic', model: 'claude-3-7-sonnet', currency: 'USD', input_per_1m: 3.0, output_per_1m: 15.0, cache_read_per_1m: 0.3, effective_from: '2025-02-01T00:00:00Z', source_label: 'Anthropic Public Pricing' },
  { provider: 'anthropic', model: 'claude-sonnet-4', currency: 'USD', input_per_1m: 3.0, output_per_1m: 15.0, cache_read_per_1m: 0.3, effective_from: '2025-05-01T00:00:00Z', source_label: 'Anthropic Public Pricing' },
  { provider: 'anthropic', model: 'claude-opus-4', currency: 'USD', input_per_1m: 15.0, output_per_1m: 75.0, cache_read_per_1m: 1.5, effective_from: '2025-05-01T00:00:00Z', source_label: 'Anthropic Public Pricing' },
  { provider: 'google', model: 'gemini-2.5-pro', currency: 'USD', input_per_1m: 1.25, output_per_1m: 10.0, cache_read_per_1m: 0.31, effective_from: '2025-04-01T00:00:00Z', source_label: 'Google Gemini API Pricing' },
  { provider: 'google', model: 'gemini-2.5-flash', currency: 'USD', input_per_1m: 0.15, output_per_1m: 0.6, cache_read_per_1m: 0.0375, effective_from: '2025-04-01T00:00:00Z', source_label: 'Google Gemini API Pricing' },
  { provider: 'deepseek', model: 'deepseek-chat', currency: 'USD', input_per_1m: 0.27, output_per_1m: 1.1, cache_read_per_1m: 0.07, effective_from: '2025-01-01T00:00:00Z', source_label: 'DeepSeek Public Pricing' },
  { provider: 'deepseek', model: 'deepseek-reasoner', currency: 'USD', input_per_1m: 0.55, output_per_1m: 2.19, cache_read_per_1m: 0.14, effective_from: '2025-01-01T00:00:00Z', source_label: 'DeepSeek Public Pricing' },
];

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function computeOperationDigest(params: {
  agentId: string;
  executable: string;
  argsTemplate: string[];
  workingDir: string;
  goal: string;
}): string {
  const canonical = JSON.stringify({
    agent_id: params.agentId,
    executable: params.executable,
    args: params.argsTemplate,
    working_dir: path.normalize(params.workingDir),
    goal: params.goal.trim(),
  });
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 24);
}

export function decimalToMicros(value: string): number {
  const trimmed = value.trim();
  const neg = trimmed.startsWith('-');
  const unsigned = neg ? trimmed.slice(1) : trimmed;
  const [whole = '0', frac = ''] = unsigned.split('.');
  const paddedFrac = (frac + '000000').slice(0, 6);
  const micros = Number(whole) * 1_000_000 + Number(paddedFrac);
  return neg ? -micros : micros;
}

export function microsToDecimal(micros: number, decimals = 2): string {
  const neg = micros < 0;
  const abs = Math.abs(micros);
  const divisor = 1_000_000;
  const val = abs / divisor;
  return `${neg ? '-' : ''}${val.toFixed(decimals)}`;
}

export function computeEffectiveTotalTokens(
  input: number | null,
  output: number | null,
  cache: number | null,
  semantics: TokenSemantics,
): number {
  const base = (input ?? 0) + (output ?? 0);
  if (semantics.cache === 'separate') {
    return base + (cache ?? 0);
  }
  // When cache is 'included_in_input' or 'unknown', do not double-count cache into total
  return base;
}

function rangeToSinceIso(range: TimeRange): string {
  const now = Date.now();
  const ms = range === '24h' ? 24 * 3600 * 1000 : range === '7d' ? 7 * 24 * 3600 * 1000 : 30 * 24 * 3600 * 1000;
  return new Date(now - ms).toISOString();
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
    this.ensureDefaultPrices();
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

  private ensureDefaultPrices(): void {
    const row = this.db.prepare('SELECT COUNT(*) as c FROM price_versions').get() as { c: number };
    if (row.c > 0) return;
    const stmt = this.db.prepare(
      `INSERT INTO price_versions (
        id, provider, model, currency, input_per_1m, output_per_1m, cache_read_per_1m, effective_from, source_label
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const p of DEFAULT_PRICES) {
      stmt.run(
        `prc_${crypto.randomBytes(5).toString('hex')}`,
        p.provider,
        p.model,
        p.currency,
        p.input_per_1m,
        p.output_per_1m,
        p.cache_read_per_1m,
        p.effective_from,
        p.source_label,
      );
    }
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

  // ===== V0.2 Connections, Usage, Charges, Quotas =====

  public createConnection(input: {
    provider: ProviderId;
    source: string;
    accountLabel: string;
    endpointUrl?: string | null;
    localPath?: string | null;
    vaultRef?: string | null;
    status: ConnectionRecord['status'];
    capabilities: ConnectionCapabilities;
    lastError?: string | null;
    actorClientId: string;
    requestId: string;
  }): { connection: ConnectionRecord; event: EventEnvelope } {
    return this.inTransaction(() => {
      const id = `conn_${crypto.randomBytes(6).toString('hex')}`;
      const accountId = `acct_${crypto.randomBytes(5).toString('hex')}`;
      const now = new Date().toISOString();

      this.db
        .prepare(`INSERT INTO accounts (id, provider, label, currency, created_at) VALUES (?, ?, ?, 'USD', ?)`)
        .run(accountId, input.provider, input.accountLabel, now);

      this.db
        .prepare(
          `INSERT INTO connections (
            id, provider, source, account_id, account_label, endpoint_url, local_path,
            status, vault_ref, capabilities_json, last_sync_at, last_error, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        )
        .run(
          id,
          input.provider,
          input.source,
          accountId,
          input.accountLabel,
          input.endpointUrl ?? null,
          input.localPath ?? null,
          input.status,
          input.vaultRef ?? null,
          JSON.stringify(input.capabilities),
          input.lastError ?? null,
          now,
        );

      const connection: ConnectionRecord = {
        id,
        provider: input.provider,
        source: input.source,
        account_id: accountId,
        account_label: input.accountLabel,
        endpoint_url: input.endpointUrl ?? null,
        status: input.status,
        capabilities: input.capabilities,
        has_secret: Boolean(input.vaultRef),
        last_sync_at: null,
        last_error: input.lastError ?? null,
        created_at: now,
      };

      const event = this.appendEvent({
        type: 'connection.changed',
        subject: { type: 'connection', id },
        correlation_id: input.requestId,
        payload: { provider: input.provider, source: input.source, status: input.status },
      });

      this.recordAudit({
        actorClientId: input.actorClientId,
        action: 'connection.create',
        targetType: 'connection',
        targetId: id,
        decision: 'allow',
        requestId: input.requestId,
        details: { provider: input.provider, source: input.source },
      });

      return { connection, event };
    });
  }

  public getConnectionInternal(id: string): (ConnectionRecord & { vault_ref: string | null; local_path: string | null }) | null {
    const row = this.db.prepare('SELECT * FROM connections WHERE id = ?').get(id) as
      | {
          id: string;
          provider: ProviderId;
          source: string;
          account_id: string;
          account_label: string;
          endpoint_url: string | null;
          local_path: string | null;
          status: ConnectionRecord['status'];
          vault_ref: string | null;
          capabilities_json: string;
          last_sync_at: string | null;
          last_error: string | null;
          created_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      provider: row.provider,
      source: row.source,
      account_id: row.account_id,
      account_label: row.account_label,
      endpoint_url: row.endpoint_url,
      local_path: row.local_path,
      status: row.status,
      vault_ref: row.vault_ref,
      capabilities: JSON.parse(row.capabilities_json) as ConnectionCapabilities,
      has_secret: Boolean(row.vault_ref),
      last_sync_at: row.last_sync_at,
      last_error: row.last_error,
      created_at: row.created_at,
    };
  }

  public listConnections(): ConnectionRecord[] {
    const rows = this.db.prepare('SELECT * FROM connections ORDER BY created_at DESC').all() as Array<{
      id: string;
      provider: ProviderId;
      source: string;
      account_id: string;
      account_label: string;
      endpoint_url: string | null;
      status: ConnectionRecord['status'];
      vault_ref: string | null;
      capabilities_json: string;
      last_sync_at: string | null;
      last_error: string | null;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      provider: row.provider,
      source: row.source,
      account_id: row.account_id,
      account_label: row.account_label,
      endpoint_url: row.endpoint_url,
      status: row.status,
      capabilities: JSON.parse(row.capabilities_json) as ConnectionCapabilities,
      has_secret: Boolean(row.vault_ref),
      last_sync_at: row.last_sync_at,
      last_error: row.last_error,
      created_at: row.created_at,
    }));
  }

  public updateConnectionStatus(
    id: string,
    patch: {
      status: ConnectionRecord['status'];
      capabilities?: ConnectionCapabilities;
      lastSyncAt?: string | null;
      lastError?: string | null;
    },
  ): void {
    const existing = this.getConnectionInternal(id);
    if (!existing) return;
    this.db
      .prepare(
        `UPDATE connections
         SET status = ?, capabilities_json = ?, last_sync_at = ?, last_error = ?
         WHERE id = ?`,
      )
      .run(
        patch.status,
        JSON.stringify(patch.capabilities ?? existing.capabilities),
        patch.lastSyncAt !== undefined ? patch.lastSyncAt : existing.last_sync_at,
        patch.lastError !== undefined ? patch.lastError : existing.last_error,
        id,
      );
  }

  public deleteConnection(id: string, actorClientId: string, requestId: string): { vaultRef: string | null; event: EventEnvelope } | null {
    return this.inTransaction(() => {
      const existing = this.getConnectionInternal(id);
      if (!existing) return null;
      this.db.prepare('DELETE FROM connections WHERE id = ?').run(id);
      const event = this.appendEvent({
        type: 'connection.changed',
        subject: { type: 'connection', id },
        correlation_id: requestId,
        payload: { deleted: true, provider: existing.provider },
      });
      this.recordAudit({
        actorClientId,
        action: 'connection.delete',
        targetType: 'connection',
        targetId: id,
        decision: 'allow',
        requestId,
        details: { provider: existing.provider },
      });
      return { vaultRef: existing.vault_ref, event };
    });
  }

  public ingestUsageFacts(
    facts: UsageFactInput[],
    requestId?: string,
  ): { inserted: number; duplicates: number; event: EventEnvelope | null } {
    return this.inTransaction(() => {
      const stmt = this.db.prepare(
        `INSERT OR IGNORE INTO usage_facts (
          id, provider, source, source_kind, connection_id, account_id,
          workspace_id, run_id, model, source_record_id, granularity,
          timestamp, observed_at, input_tokens, output_tokens, cache_tokens,
          reasoning_tokens, token_semantics_json, cost_micros, currency,
          measurement, coverage, parser_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      let inserted = 0;
      let duplicates = 0;
      const now = new Date().toISOString();

      for (const f of facts) {
        const res = stmt.run(
          `uf_${crypto.randomBytes(6).toString('hex')}`,
          f.provider,
          f.source,
          f.source_kind,
          f.connection_id,
          f.account_id,
          f.workspace_id ?? null,
          f.run_id ?? null,
          f.model,
          f.source_record_id,
          f.granularity,
          f.timestamp,
          f.observed_at ?? now,
          f.input_tokens,
          f.output_tokens,
          f.cache_tokens ?? null,
          f.reasoning_tokens ?? null,
          JSON.stringify(f.token_semantics ?? { cache: 'unknown', reasoning: 'unknown' }),
          f.cost ? decimalToMicros(f.cost) : null,
          f.currency ?? null,
          f.measurement,
          f.coverage,
          f.parser_version,
        );
        if (Number(res.changes) > 0) inserted++;
        else duplicates++;
      }

      const event =
        inserted > 0
          ? this.appendEvent({
              type: 'usage.changed',
              subject: { type: 'usage', id: facts[0]?.connection_id ?? 'import' },
              correlation_id: requestId,
              payload: { inserted, duplicates },
            })
          : null;

      return { inserted, duplicates, event };
    });
  }

  public recordCharge(
    input: CreateChargeInput,
    actorClientId: string,
    requestId: string,
  ): { charge: ChargeRecord; inserted: boolean; event: EventEnvelope | null } {
    return this.inTransaction(() => {
      const id = `chg_${crypto.randomBytes(6).toString('hex')}`;
      const now = new Date().toISOString();
      const bookedAt = input.booked_at ?? now;
      const sourceRecordId = input.source_record_id ?? `manual_${crypto.randomBytes(6).toString('hex')}`;
      const amountMicros = decimalToMicros(input.amount);

      const res = this.db
        .prepare(
          `INSERT OR IGNORE INTO charges (
            id, account_id, provider, charge_type, amount_micros, currency,
            booked_at, period_start, period_end, source_record_id, measurement, note, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.account_id,
          input.provider,
          input.charge_type,
          amountMicros,
          input.currency.toUpperCase(),
          bookedAt,
          input.period_start ?? null,
          input.period_end ?? null,
          sourceRecordId,
          input.measurement,
          input.note ?? null,
          now,
        );

      const inserted = Number(res.changes) > 0;
      const charge: ChargeRecord = {
        id,
        account_id: input.account_id,
        provider: input.provider,
        charge_type: input.charge_type,
        amount: microsToDecimal(amountMicros, 2),
        currency: input.currency.toUpperCase(),
        booked_at: bookedAt,
        period_start: input.period_start ?? null,
        period_end: input.period_end ?? null,
        source_record_id: sourceRecordId,
        measurement: input.measurement,
        note: input.note ?? null,
        created_at: now,
      };

      const event = inserted
        ? this.appendEvent({
            type: 'usage.changed',
            subject: { type: 'charge', id },
            correlation_id: requestId,
            payload: { charge_type: charge.charge_type, currency: charge.currency, amount: charge.amount },
          })
        : null;

      if (inserted) {
        this.recordAudit({
          actorClientId,
          action: 'charge.create',
          targetType: 'charge',
          targetId: id,
          decision: 'allow',
          requestId,
          details: { provider: charge.provider, charge_type: charge.charge_type, currency: charge.currency },
        });
      }

      return { charge, inserted, event };
    });
  }

  public listCharges(limit = 50): ChargeRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM charges ORDER BY booked_at DESC LIMIT ?')
      .all(limit) as Array<{
      id: string;
      account_id: string;
      provider: string;
      charge_type: ChargeRecord['charge_type'];
      amount_micros: number;
      currency: string;
      booked_at: string;
      period_start: string | null;
      period_end: string | null;
      source_record_id: string;
      measurement: Measurement;
      note: string | null;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      account_id: r.account_id,
      provider: r.provider,
      charge_type: r.charge_type,
      amount: microsToDecimal(r.amount_micros, 2),
      currency: r.currency,
      booked_at: r.booked_at,
      period_start: r.period_start,
      period_end: r.period_end,
      source_record_id: r.source_record_id,
      measurement: r.measurement,
      note: r.note,
      created_at: r.created_at,
    }));
  }

  public recordQuotaSnapshot(
    input: CreateQuotaSnapshotInput,
    requestId?: string,
  ): { snapshot: QuotaSnapshotRecord; event: EventEnvelope } {
    return this.inTransaction(() => {
      const id = `qta_${crypto.randomBytes(6).toString('hex')}`;
      const observedAt = input.observed_at ?? new Date().toISOString();

      this.db
        .prepare(
          `INSERT INTO quota_snapshots (
            id, account_id, provider, quota_scope, window_id, window_type,
            unit, limit_value, used_value, remaining_value, percent_used,
            reset_at, observed_at, measurement, source_label
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.account_id,
          input.provider,
          input.quota_scope,
          input.window_id,
          input.window_type,
          input.unit,
          input.limit_value ?? null,
          input.used_value ?? null,
          input.remaining_value ?? null,
          input.percent_used ?? null,
          input.reset_at ?? null,
          observedAt,
          input.measurement,
          input.source_label,
        );

      const event = this.appendEvent({
        type: 'quota.changed',
        subject: { type: 'quota', id },
        correlation_id: requestId,
        payload: { provider: input.provider, window_id: input.window_id },
      });

      const all = this.listLatestQuotas();
      const snapshot = all.find((q) => q.id === id)!;
      return { snapshot, event };
    });
  }

  public listLatestQuotas(nowMs = Date.now()): QuotaSnapshotRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM quota_snapshots ORDER BY observed_at DESC')
      .all() as Array<{
      id: string;
      account_id: string;
      provider: string;
      quota_scope: string;
      window_id: string;
      window_type: QuotaSnapshotRecord['window_type'];
      unit: string;
      limit_value: number | null;
      used_value: number | null;
      remaining_value: number | null;
      percent_used: number | null;
      reset_at: string | null;
      observed_at: string;
      measurement: Measurement;
      source_label: string;
    }>;

    // Group by (account_id, quota_scope, window_id) keeping history sorted newest first
    const groups = new Map<string, typeof rows>();
    for (const r of rows) {
      const key = `${r.account_id}::${r.quota_scope}::${r.window_id}`;
      const list = groups.get(key) ?? [];
      list.push(r);
      groups.set(key, list);
    }

    const result: QuotaSnapshotRecord[] = [];
    const STALE_MS = 6 * 3600 * 1000;

    for (const list of groups.values()) {
      const latest = list[0]!;
      const latestMs = Date.parse(latest.observed_at);
      const stale = Number.isFinite(latestMs) ? nowMs - latestMs > STALE_MS : true;

      let remaining = latest.remaining_value;
      let remainingIsComputed = false;
      if (remaining === null && latest.limit_value !== null && latest.used_value !== null) {
        remaining = Math.max(0, latest.limit_value - latest.used_value);
        remainingIsComputed = true;
      }

      let percentUsed = latest.percent_used;
      if (percentUsed === null && latest.limit_value !== null && latest.limit_value > 0 && latest.used_value !== null) {
        percentUsed = Math.min(100, Math.max(0, (latest.used_value / latest.limit_value) * 100));
      }

      // Burn-rate & exhaustion prediction ONLY when fresh, >= 2 samples in same window, positive burn rate, and known remaining
      let burnRatePerHour: number | null = null;
      let predictedExhaustAt: string | null = null;
      if (!stale && list.length >= 2 && latest.used_value !== null && remaining !== null) {
        const prev = list[1]!;
        if (prev.used_value !== null && prev.unit === latest.unit) {
          const dtHours = (Date.parse(latest.observed_at) - Date.parse(prev.observed_at)) / 3600_000;
          const deltaUsed = latest.used_value - prev.used_value;
          if (dtHours > 0.01 && deltaUsed > 0) {
            burnRatePerHour = Number((deltaUsed / dtHours).toFixed(2));
            const hoursLeft = remaining / burnRatePerHour;
            const exhaustMs = latestMs + hoursLeft * 3600_000;
            // Only predict if it exhausts before reset_at (if reset_at is known)
            if (!latest.reset_at || exhaustMs < Date.parse(latest.reset_at)) {
              predictedExhaustAt = new Date(exhaustMs).toISOString();
            }
          }
        }
      }

      result.push({
        id: latest.id,
        account_id: latest.account_id,
        provider: latest.provider,
        quota_scope: latest.quota_scope,
        window_id: latest.window_id,
        window_type: latest.window_type,
        unit: latest.unit,
        limit_value: latest.limit_value,
        used_value: latest.used_value,
        remaining_value: remaining,
        remaining_is_computed: remainingIsComputed,
        percent_used: percentUsed !== null ? Number(percentUsed.toFixed(1)) : null,
        reset_at: latest.reset_at,
        observed_at: latest.observed_at,
        measurement: latest.measurement,
        source_label: latest.source_label,
        burn_rate_per_hour: burnRatePerHour,
        predicted_exhaust_at: predictedExhaustAt,
        stale,
      });
    }

    return result;
  }

  public listPrices(): PriceVersion[] {
    return this.db.prepare('SELECT * FROM price_versions ORDER BY provider, model').all() as PriceVersion[];
  }

  private findPrice(provider: string, model: string): PriceVersion | null {
    const exact = this.db
      .prepare('SELECT * FROM price_versions WHERE provider = ? AND model = ? ORDER BY effective_from DESC LIMIT 1')
      .get(provider, model) as PriceVersion | undefined;
    if (exact) return exact;
    // Prefix match (e.g. claude-sonnet-4-20250514 -> claude-sonnet-4)
    const allForProvider = this.db
      .prepare('SELECT * FROM price_versions WHERE provider = ? ORDER BY length(model) DESC')
      .all(provider) as PriceVersion[];
    for (const p of allForProvider) {
      if (model.toLowerCase().startsWith(p.model.toLowerCase())) return p;
    }
    return null;
  }

  private estimateFactCostMicros(
    provider: string,
    model: string,
    input: number | null,
    output: number | null,
    cache: number | null,
    semantics: TokenSemantics,
  ): number | null {
    const price = this.findPrice(provider, model);
    if (!price) return null;

    const inTokens = input ?? 0;
    const outTokens = output ?? 0;
    const cacheTokens = cache ?? 0;

    let uncachedInput = inTokens;
    if (semantics.cache === 'included_in_input') {
      uncachedInput = Math.max(0, inTokens - cacheTokens);
    }

    const inputUsd = (uncachedInput / 1_000_000) * price.input_per_1m;
    const outputUsd = (outTokens / 1_000_000) * price.output_per_1m;
    const cacheUsd =
      cacheTokens > 0 && price.cache_read_per_1m !== null ? (cacheTokens / 1_000_000) * price.cache_read_per_1m : 0;

    return Math.round((inputUsd + outputUsd + cacheUsd) * 1_000_000);
  }

  public getUsageSummary(range: TimeRange, timezone: string): UsageSummary {
    const sinceIso = rangeToSinceIso(range);
    const facts = this.db
      .prepare('SELECT * FROM usage_facts WHERE timestamp >= ? ORDER BY timestamp ASC')
      .all(sinceIso) as Array<{
      provider: string;
      model: string;
      timestamp: string;
      input_tokens: number | null;
      output_tokens: number | null;
      cache_tokens: number | null;
      reasoning_tokens: number | null;
      token_semantics_json: string;
      cost_micros: number | null;
      currency: string | null;
      measurement: Measurement;
    }>;

    let totalTokens = 0;
    let totalInput = 0;
    let totalOutput = 0;
    let totalCache = 0;
    let reasoningSum = 0;
    let hasReasoning = false;
    let estimatedUsdMicros = 0;
    let hasEstimate = false;

    const providerMap = new Map<
      string,
      { request_count: number; total_tokens: number; input_tokens: number; output_tokens: number; cache_tokens: number; estMicros: number; hasEst: boolean; measurement: Measurement }
    >();
    const modelMap = new Map<
      string,
      { provider: string; model: string; request_count: number; total_tokens: number; input_tokens: number; output_tokens: number; cache_tokens: number; estMicros: number; hasEst: boolean; measurement: Measurement }
    >();
    const dailyMap = new Map<
      string,
      { date: string; total_tokens: number; input_tokens: number; output_tokens: number; cache_tokens: number; request_count: number }
    >();

    for (const f of facts) {
      const semantics = JSON.parse(f.token_semantics_json) as TokenSemantics;
      const effTotal = computeEffectiveTotalTokens(f.input_tokens, f.output_tokens, f.cache_tokens, semantics);
      const inp = f.input_tokens ?? 0;
      const out = f.output_tokens ?? 0;
      const cac = f.cache_tokens ?? 0;

      totalTokens += effTotal;
      totalInput += inp;
      totalOutput += out;
      totalCache += cac;
      if (f.reasoning_tokens !== null) {
        hasReasoning = true;
        reasoningSum += f.reasoning_tokens;
      }

      const estMicros =
        f.cost_micros !== null && (!f.currency || f.currency === 'USD')
          ? f.cost_micros
          : this.estimateFactCostMicros(f.provider, f.model, f.input_tokens, f.output_tokens, f.cache_tokens, semantics);

      if (estMicros !== null) {
        hasEstimate = true;
        estimatedUsdMicros += estMicros;
      }

      const pAgg = providerMap.get(f.provider) ?? {
        request_count: 0,
        total_tokens: 0,
        input_tokens: 0,
        output_tokens: 0,
        cache_tokens: 0,
        estMicros: 0,
        hasEst: false,
        measurement: f.measurement,
      };
      pAgg.request_count += 1;
      pAgg.total_tokens += effTotal;
      pAgg.input_tokens += inp;
      pAgg.output_tokens += out;
      pAgg.cache_tokens += cac;
      if (estMicros !== null) {
        pAgg.estMicros += estMicros;
        pAgg.hasEst = true;
      }
      providerMap.set(f.provider, pAgg);

      const mKey = `${f.provider}::${f.model}`;
      const mAgg = modelMap.get(mKey) ?? {
        provider: f.provider,
        model: f.model,
        request_count: 0,
        total_tokens: 0,
        input_tokens: 0,
        output_tokens: 0,
        cache_tokens: 0,
        estMicros: 0,
        hasEst: false,
        measurement: f.measurement,
      };
      mAgg.request_count += 1;
      mAgg.total_tokens += effTotal;
      mAgg.input_tokens += inp;
      mAgg.output_tokens += out;
      mAgg.cache_tokens += cac;
      if (estMicros !== null) {
        mAgg.estMicros += estMicros;
        mAgg.hasEst = true;
      }
      modelMap.set(mKey, mAgg);

      const day = f.timestamp.slice(0, 10);
      const dAgg = dailyMap.get(day) ?? {
        date: day,
        total_tokens: 0,
        input_tokens: 0,
        output_tokens: 0,
        cache_tokens: 0,
        request_count: 0,
      };
      dAgg.total_tokens += effTotal;
      dAgg.input_tokens += inp;
      dAgg.output_tokens += out;
      dAgg.cache_tokens += cac;
      dAgg.request_count += 1;
      dailyMap.set(day, dAgg);
    }

    // Separated actual charges per currency (never mix currencies, never add estimated into confirmed actual!)
    const chargeRows = this.db
      .prepare('SELECT charge_type, amount_micros, currency FROM charges WHERE booked_at >= ?')
      .all(sinceIso) as Array<{
      charge_type: ChargeRecord['charge_type'];
      amount_micros: number;
      currency: string;
    }>;

    const currencyMap = new Map<string, { api: number; sub: number; adj: number }>();
    for (const c of chargeRows) {
      const bucket = currencyMap.get(c.currency) ?? { api: 0, sub: 0, adj: 0 };
      if (c.charge_type === 'api_actual') bucket.api += c.amount_micros;
      else if (c.charge_type === 'subscription') bucket.sub += c.amount_micros;
      else bucket.adj += c.amount_micros;
      currencyMap.set(c.currency, bucket);
    }

    if (hasEstimate && !currencyMap.has('USD')) {
      currencyMap.set('USD', { api: 0, sub: 0, adj: 0 });
    }

    const costs_by_currency: CurrencyCostSummary[] = Array.from(currencyMap.entries()).map(([currency, b]) => {
      const confirmed = b.api + b.sub + b.adj;
      return {
        currency,
        confirmed_total: microsToDecimal(confirmed, 2),
        api_actual: microsToDecimal(b.api, 2),
        subscription_actual: microsToDecimal(b.sub, 2),
        refunds_and_adjustments: microsToDecimal(b.adj, 2),
        estimated_api_cost: currency === 'USD' && hasEstimate ? microsToDecimal(estimatedUsdMicros, 4) : null,
        measurement_note: '已确认支出与模型估算严格分离，避免重复计费。',
      };
    });

    return {
      generated_at: new Date().toISOString(),
      time_range: range,
      timezone,
      totals: {
        request_count: facts.length,
        total_tokens: facts.length > 0 ? totalTokens : null,
        input_tokens: totalInput,
        output_tokens: totalOutput,
        cache_tokens: totalCache,
        reasoning_tokens: hasReasoning ? reasoningSum : null,
        measurement: facts.length > 0 ? 'reported' : 'unknown',
        coverage: facts.length > 0 ? 'partial' : 'unknown',
      },
      by_provider: Array.from(providerMap.entries())
        .map(([provider, a]) => ({
          provider,
          request_count: a.request_count,
          total_tokens: a.total_tokens,
          input_tokens: a.input_tokens,
          output_tokens: a.output_tokens,
          cache_tokens: a.cache_tokens,
          estimated_cost_usd: a.hasEst ? microsToDecimal(a.estMicros, 4) : null,
          measurement: a.measurement,
        }))
        .sort((a, b) => b.total_tokens - a.total_tokens),
      by_model: Array.from(modelMap.values())
        .map((m) => ({
          provider: m.provider,
          model: m.model,
          request_count: m.request_count,
          total_tokens: m.total_tokens,
          input_tokens: m.input_tokens,
          output_tokens: m.output_tokens,
          cache_tokens: m.cache_tokens,
          estimated_cost_usd: m.hasEst ? microsToDecimal(m.estMicros, 4) : null,
          measurement: m.measurement,
        }))
        .sort((a, b) => b.total_tokens - a.total_tokens),
      daily_trend: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      costs_by_currency,
      quotas: this.listLatestQuotas(),
    };
  }

  // ===== V0.3 Agent Registry, Task DAG, Runs, Logs, Artifacts & Approvals =====

  public upsertAgent(input: {
    id?: string;
    name: string;
    driverType: AgentDriverType;
    executable: string;
    resolvedPath: string | null;
    argsTemplate: string[];
    version: string | null;
    workingDir: string;
    status: AgentStatus;
    capabilities: AgentCapabilities;
    requireApproval: boolean;
    lastProbedAt: string | null;
    lastError: string | null;
  }): { agent: AgentRecord; event: EventEnvelope } {
    return this.inTransaction(() => {
      const id = input.id ?? `agt_${crypto.randomBytes(5).toString('hex')}`;
      const existing = this.getAgent(id);
      const now = new Date().toISOString();

      if (existing) {
        this.db
          .prepare(
            `UPDATE agents
             SET name = ?, driver_type = ?, executable = ?, resolved_path = ?,
                 args_template_json = ?, version = ?, working_dir = ?, status = ?,
                 capabilities_json = ?, require_approval = ?, last_probed_at = ?, last_error = ?
             WHERE id = ?`,
          )
          .run(
            input.name,
            input.driverType,
            input.executable,
            input.resolvedPath,
            JSON.stringify(input.argsTemplate),
            input.version,
            input.workingDir,
            input.status,
            JSON.stringify(input.capabilities),
            input.requireApproval ? 1 : 0,
            input.lastProbedAt,
            input.lastError,
            id,
          );
      } else {
        this.db
          .prepare(
            `INSERT INTO agents (
              id, name, driver_type, executable, resolved_path, args_template_json,
              version, working_dir, status, capabilities_json, require_approval,
              last_probed_at, last_error, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            id,
            input.name,
            input.driverType,
            input.executable,
            input.resolvedPath,
            JSON.stringify(input.argsTemplate),
            input.version,
            input.workingDir,
            input.status,
            JSON.stringify(input.capabilities),
            input.requireApproval ? 1 : 0,
            input.lastProbedAt,
            input.lastError,
            now,
          );
      }

      const agent = this.getAgent(id)!;
      const event = this.appendEvent({
        type: 'agent.status_changed',
        subject: { type: 'agent', id },
        payload: { name: agent.name, status: agent.status, version: agent.version },
      });
      return { agent, event };
    });
  }

  public getAgent(id: string): AgentRecord | null {
    const row = this.db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as
      | {
          id: string;
          name: string;
          driver_type: AgentDriverType;
          executable: string;
          resolved_path: string | null;
          args_template_json: string;
          version: string | null;
          working_dir: string;
          status: AgentStatus;
          capabilities_json: string;
          require_approval: number;
          last_probed_at: string | null;
          last_error: string | null;
          created_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      driver_type: row.driver_type,
      executable: row.executable,
      resolved_path: row.resolved_path,
      args_template: JSON.parse(row.args_template_json) as string[],
      version: row.version,
      working_dir: row.working_dir,
      status: row.status,
      capabilities: JSON.parse(row.capabilities_json) as AgentCapabilities,
      require_approval: Boolean(row.require_approval),
      last_probed_at: row.last_probed_at,
      last_error: row.last_error,
      created_at: row.created_at,
    };
  }

  public listAgents(): AgentRecord[] {
    const rows = this.db.prepare('SELECT id FROM agents ORDER BY created_at ASC').all() as Array<{ id: string }>;
    return rows.map((r) => this.getAgent(r.id)!);
  }

  public deleteAgent(id: string): boolean {
    const res = this.db.prepare('DELETE FROM agents WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  private getTaskDependencies(taskId: string): string[] {
    const rows = this.db
      .prepare('SELECT depends_on_task_id FROM task_edges WHERE task_id = ?')
      .all(taskId) as Array<{ depends_on_task_id: string }>;
    return rows.map((r) => r.depends_on_task_id);
  }

  private wouldCreateCycle(newTaskId: string, dependsOn: string[]): boolean {
    const visited = new Set<string>();
    const stack = [...dependsOn];
    while (stack.length > 0) {
      const curr = stack.pop()!;
      if (curr === newTaskId) return true;
      if (visited.has(curr)) continue;
      visited.add(curr);
      const parents = this.getTaskDependencies(curr);
      stack.push(...parents);
    }
    return false;
  }

  public getTask(id: string): TaskRecord | null {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as
      | {
          id: string;
          revision: number;
          title: string;
          goal: string;
          agent_id: string;
          working_dir: string;
          priority: TaskPriority;
          status: TaskStatus;
          require_approval: number;
          blocked_reason: string | null;
          latest_run_id: string | null;
          operation_digest: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      revision: row.revision,
      title: row.title,
      goal: row.goal,
      agent_id: row.agent_id,
      working_dir: row.working_dir,
      priority: row.priority,
      status: row.status,
      require_approval: Boolean(row.require_approval),
      depends_on: this.getTaskDependencies(row.id),
      blocked_reason: row.blocked_reason,
      latest_run_id: row.latest_run_id,
      operation_digest: row.operation_digest,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  public listTasks(): TaskRecord[] {
    const rows = this.db.prepare('SELECT id FROM tasks ORDER BY created_at DESC').all() as Array<{ id: string }>;
    return rows.map((r) => this.getTask(r.id)!);
  }

  public createTask(input: {
    title: string;
    goal: string;
    agentId: string;
    workingDir?: string;
    priority: TaskPriority;
    requireApproval?: boolean;
    dependsOn: string[];
    autoQueue: boolean;
  }): { task: TaskRecord; approval?: ApprovalRecord; events: EventEnvelope[] } {
    return this.inTransaction(() => {
      const agent = this.getAgent(input.agentId);
      if (!agent) {
        const err = new Error('AGENT_NOT_FOUND');
        (err as Error & { code?: string }).code = 'NOT_FOUND';
        throw err;
      }

      const id = `tsk_${crypto.randomBytes(5).toString('hex')}`;
      for (const depId of input.dependsOn) {
        if (!this.getTask(depId)) {
          const err = new Error(`DEPENDENCY_NOT_FOUND:${depId}`);
          (err as Error & { code?: string }).code = 'VALIDATION_ERROR';
          throw err;
        }
      }
      if (this.wouldCreateCycle(id, input.dependsOn)) {
        const err = new Error('TASK_DAG_CYCLE_DETECTED');
        (err as Error & { code?: string }).code = 'VALIDATION_ERROR';
        throw err;
      }

      const workingDir = input.workingDir?.trim() || agent.working_dir;
      const requireApproval = input.requireApproval ?? agent.require_approval;
      const digest = computeOperationDigest({
        agentId: agent.id,
        executable: agent.executable,
        argsTemplate: agent.args_template,
        workingDir,
        goal: input.goal,
      });

      // Determine initial status based on upstream dependencies & approval policy
      let status: TaskStatus = input.autoQueue ? 'queued' : 'draft';
      let blockedReason: string | null = null;
      if (input.dependsOn.length > 0) {
        const deps = input.dependsOn.map((d) => this.getTask(d)!);
        const failedDep = deps.find((d) => d.status === 'failed' || d.status === 'cancelled');
        if (failedDep) {
          status = 'blocked';
          blockedReason = `上游任务「${failedDep.title}」已失败或取消`;
        } else if (deps.some((d) => d.status !== 'succeeded')) {
          status = 'blocked';
          blockedReason = '等待上游依赖任务完成';
        }
      }

      if (status === 'queued' && requireApproval) {
        status = 'awaiting_approval';
      }

      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO tasks (
            id, revision, title, goal, agent_id, working_dir, priority,
            status, require_approval, blocked_reason, latest_run_id,
            operation_digest, created_at, updated_at
          ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        )
        .run(
          id,
          input.title,
          input.goal,
          agent.id,
          workingDir,
          input.priority,
          status,
          requireApproval ? 1 : 0,
          blockedReason,
          digest,
          now,
          now,
        );

      const edgeStmt = this.db.prepare('INSERT INTO task_edges (task_id, depends_on_task_id) VALUES (?, ?)');
      for (const depId of input.dependsOn) {
        edgeStmt.run(id, depId);
      }

      const events: EventEnvelope[] = [];
      let approval: ApprovalRecord | undefined;

      if (status === 'awaiting_approval') {
        const createdApp = this.ensurePendingApproval(id, 1, agent, workingDir, input.title, digest);
        approval = createdApp.approval;
        events.push(createdApp.event);
      }

      const task = this.getTask(id)!;
      events.push(
        this.appendEvent({
          type: 'task.changed',
          subject: { type: 'task', id },
          payload: { title: task.title, status: task.status, revision: task.revision },
        }),
      );

      return { task, ...(approval ? { approval } : {}), events };
    });
  }

  private ensurePendingApproval(
    taskId: string,
    revision: number,
    agent: AgentRecord,
    workingDir: string,
    title: string,
    digest: string,
  ): { approval: ApprovalRecord; event: EventEnvelope } {
    const id = `apr_${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date().toISOString();
    const summary = `${agent.name} (${agent.executable}) 请求在 ${workingDir} 执行任务「${title}」`;

    this.db
      .prepare(
        `INSERT INTO approvals (
          id, task_id, task_revision, agent_id, operation_digest,
          summary, working_dir, status, decided_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?)`,
      )
      .run(id, taskId, revision, agent.id, digest, summary, workingDir, now);

    const approval: ApprovalRecord = {
      id,
      task_id: taskId,
      task_revision: revision,
      agent_id: agent.id,
      operation_digest: digest,
      summary,
      working_dir: workingDir,
      status: 'pending',
      decided_at: null,
      created_at: now,
    };

    const event = this.appendEvent({
      type: 'approval.requested',
      subject: { type: 'approval', id },
      payload: { task_id: taskId, operation_digest: digest, summary },
    });

    return { approval, event };
  }

  /**
   * A07: Editing a task's goal or working_dir increments revision, recomputes operation_digest,
   * and IMMEDIATELY invalidates any existing approvals bound to the previous digest!
   */
  public updateTask(
    taskId: string,
    patch: { title?: string; goal?: string; workingDir?: string; priority?: TaskPriority },
  ): { task: TaskRecord; invalidatedApprovals: number; events: EventEnvelope[] } {
    return this.inTransaction(() => {
      const current = this.getTask(taskId);
      if (!current) {
        const err = new Error('TASK_NOT_FOUND');
        (err as Error & { code?: string }).code = 'NOT_FOUND';
        throw err;
      }
      if (current.status === 'running') {
        const err = new Error('CANNOT_EDIT_RUNNING_TASK');
        (err as Error & { code?: string }).code = 'VERSION_CONFLICT';
        throw err;
      }

      const agent = this.getAgent(current.agent_id)!;
      const nextTitle = patch.title?.trim() || current.title;
      const nextGoal = patch.goal?.trim() || current.goal;
      const nextWorkingDir = patch.workingDir?.trim() || current.working_dir;
      const nextPriority = patch.priority ?? current.priority;
      const nextRevision = current.revision + 1;

      const nextDigest = computeOperationDigest({
        agentId: agent.id,
        executable: agent.executable,
        argsTemplate: agent.args_template,
        workingDir: nextWorkingDir,
        goal: nextGoal,
      });

      let invalidatedApprovals = 0;
      let nextStatus = current.status;
      const events: EventEnvelope[] = [];

      if (nextDigest !== current.operation_digest) {
        const inv = this.db
          .prepare(
            `UPDATE approvals
             SET status = 'invalidated', decided_at = ?
             WHERE task_id = ? AND status IN ('pending', 'approved')`,
          )
          .run(new Date().toISOString(), taskId);
        invalidatedApprovals = Number(inv.changes);

        if (current.require_approval && (current.status === 'queued' || current.status === 'awaiting_approval')) {
          nextStatus = 'awaiting_approval';
          const created = this.ensurePendingApproval(taskId, nextRevision, agent, nextWorkingDir, nextTitle, nextDigest);
          events.push(created.event);
        }
      }

      const now = new Date().toISOString();
      this.db
        .prepare(
          `UPDATE tasks
           SET revision = ?, title = ?, goal = ?, working_dir = ?, priority = ?,
               status = ?, operation_digest = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(nextRevision, nextTitle, nextGoal, nextWorkingDir, nextPriority, nextStatus, nextDigest, now, taskId);

      const task = this.getTask(taskId)!;
      events.push(
        this.appendEvent({
          type: 'task.changed',
          subject: { type: 'task', id: taskId },
          payload: { revision: task.revision, status: task.status, invalidated_approvals: invalidatedApprovals },
        }),
      );

      return { task, invalidatedApprovals, events };
    });
  }

  public listApprovals(): ApprovalRecord[] {
    return this.db.prepare('SELECT * FROM approvals ORDER BY created_at DESC LIMIT 50').all() as ApprovalRecord[];
  }

  public decideApproval(
    approvalId: string,
    decision: 'approve' | 'reject',
    actorClientId: string,
    requestId: string,
  ): { approval: ApprovalRecord; task: TaskRecord; events: EventEnvelope[] } | null {
    return this.inTransaction(() => {
      const row = this.db.prepare('SELECT * FROM approvals WHERE id = ?').get(approvalId) as ApprovalRecord | undefined;
      if (!row || row.status !== 'pending') return null;

      const task = this.getTask(row.task_id);
      if (!task) return null;

      // A07 check: ensure task digest hasn't changed!
      if (task.operation_digest !== row.operation_digest) {
        this.db
          .prepare(`UPDATE approvals SET status = 'invalidated', decided_at = ? WHERE id = ?`)
          .run(new Date().toISOString(), approvalId);
        return null;
      }

      const now = new Date().toISOString();
      const nextApprovalStatus = decision === 'approve' ? 'approved' : 'rejected';
      this.db
        .prepare(`UPDATE approvals SET status = ?, decided_at = ? WHERE id = ?`)
        .run(nextApprovalStatus, now, approvalId);

      const nextTaskStatus: TaskStatus = decision === 'approve' ? 'queued' : 'cancelled';
      this.db.prepare(`UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?`).run(nextTaskStatus, now, task.id);

      const events: EventEnvelope[] = [];
      events.push(
        this.appendEvent({
          type: 'approval.resolved',
          subject: { type: 'approval', id: approvalId },
          correlation_id: requestId,
          payload: { task_id: task.id, decision: nextApprovalStatus },
        }),
      );

      if (decision === 'reject') {
        events.push(...this.propagateTaskTerminalState(task.id, 'cancelled'));
      }

      this.recordAudit({
        actorClientId,
        action: `approval.${decision}`,
        targetType: 'task',
        targetId: task.id,
        decision: decision === 'approve' ? 'allow' : 'deny',
        requestId,
        details: { approval_id: approvalId, operation_digest: row.operation_digest },
      });

      const updatedApproval = this.db.prepare('SELECT * FROM approvals WHERE id = ?').get(approvalId) as ApprovalRecord;
      return { approval: updatedApproval, task: this.getTask(task.id)!, events };
    });
  }

  public hasValidApproval(taskId: string, operationDigest: string): boolean {
    const row = this.db
      .prepare(
        `SELECT id FROM approvals
         WHERE task_id = ? AND operation_digest = ? AND status = 'approved'
         LIMIT 1`,
      )
      .get(taskId, operationDigest);
    return Boolean(row);
  }

  public buildHandoffContext(taskId: string): string | null {
    const depIds = this.getTaskDependencies(taskId);
    if (depIds.length === 0) return null;

    const sections: string[] = [];
    for (const depId of depIds) {
      const depTask = this.getTask(depId);
      const arts = this.db
        .prepare('SELECT * FROM artifacts WHERE task_id = ? ORDER BY created_at DESC LIMIT 1')
        .all(depId) as ArtifactRecord[];
      if (depTask && arts.length > 0) {
        const art = arts[0]!;
        sections.push(
          `### Upstream Task: ${depTask.title} (${depTask.id}, sha256:${art.sha256.slice(0, 12)})\n${art.content.slice(0, 4000)}`,
        );
      }
    }
    return sections.length > 0 ? sections.join('\n\n---\n\n') : null;
  }

  public createRunForTask(taskId: string): { run: RunRecord; events: EventEnvelope[] } {
    return this.inTransaction(() => {
      const task = this.getTask(taskId);
      if (!task) throw new Error('TASK_NOT_FOUND');

      // Check dependencies
      for (const depId of task.depends_on) {
        const dep = this.getTask(depId);
        if (!dep || dep.status !== 'succeeded') {
          const err = new Error('UPSTREAM_DEPENDENCY_NOT_SUCCEEDED');
          (err as Error & { code?: string }).code = 'VERSION_CONFLICT';
          throw err;
        }
      }

      // Check A07 approval boundary
      if (task.require_approval && !this.hasValidApproval(task.id, task.operation_digest)) {
        const agent = this.getAgent(task.agent_id)!;
        const pendingExists = this.db
          .prepare(`SELECT id FROM approvals WHERE task_id = ? AND operation_digest = ? AND status = 'pending'`)
          .get(task.id, task.operation_digest);
        const events: EventEnvelope[] = [];
        if (!pendingExists) {
          const created = this.ensurePendingApproval(
            task.id,
            task.revision,
            agent,
            task.working_dir,
            task.title,
            task.operation_digest,
          );
          events.push(created.event);
        }
        this.db
          .prepare(`UPDATE tasks SET status = 'awaiting_approval', updated_at = ? WHERE id = ?`)
          .run(new Date().toISOString(), task.id);
        const err = new Error('APPROVAL_REQUIRED_FOR_CURRENT_DIGEST');
        (err as Error & { code?: string; events?: EventEnvelope[] }).code = 'FORBIDDEN';
        (err as Error & { events?: EventEnvelope[] }).events = events;
        throw err;
      }

      const agent = this.getAgent(task.agent_id);
      if (!agent) throw new Error('AGENT_NOT_FOUND');

      const attemptRow = this.db
        .prepare('SELECT MAX(attempt) as a FROM runs WHERE task_id = ?')
        .get(task.id) as { a: number | null };
      const attempt = (attemptRow?.a ?? 0) + 1;
      const runId = `run_${crypto.randomBytes(6).toString('hex')}`;
      const now = new Date().toISOString();
      const handoff = this.buildHandoffContext(task.id);

      this.db
        .prepare(
          `INSERT INTO runs (
            id, task_id, task_revision, attempt, agent_id, agent_name,
            status, pid, operation_digest, handoff_context, exit_code,
            error_message, started_at, finished_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'starting', NULL, ?, ?, NULL, NULL, ?, NULL, ?)`,
        )
        .run(runId, task.id, task.revision, attempt, agent.id, agent.name, task.operation_digest, handoff, now, now);

      this.db
        .prepare(`UPDATE tasks SET status = 'running', latest_run_id = ?, updated_at = ? WHERE id = ?`)
        .run(runId, now, task.id);

      const run = this.getRun(runId)!;
      const events = [
        this.appendEvent({
          type: 'run.started',
          subject: { type: 'run', id: runId },
          payload: { task_id: task.id, agent_id: agent.id, attempt },
        }),
      ];
      return { run, events };
    });
  }

  public getRun(runId: string): RunRecord | null {
    const row = this.db.prepare('SELECT * FROM runs WHERE id = ?').get(runId) as RunRecord | undefined;
    return row ?? null;
  }

  public listRuns(limit = 50): RunRecord[] {
    return this.db.prepare('SELECT * FROM runs ORDER BY created_at DESC LIMIT ?').all(limit) as RunRecord[];
  }

  public markRunRunning(runId: string, pid: number | null): void {
    this.db.prepare(`UPDATE runs SET status = 'running', pid = ? WHERE id = ?`).run(pid, runId);
  }

  public appendRunLog(runId: string, stream: 'stdout' | 'stderr' | 'system', content: string): RunLogChunk {
    const now = new Date().toISOString();
    const res = this.db
      .prepare('INSERT INTO run_logs (run_id, stream, content, occurred_at) VALUES (?, ?, ?, ?)')
      .run(runId, stream, content, now);
    return {
      offset: Number(res.lastInsertRowid),
      run_id: runId,
      stream,
      content,
      occurred_at: now,
    };
  }

  public listRunLogs(runId: string, afterOffset = 0, limit = 300): RunLogChunk[] {
    return this.db
      .prepare(
        `SELECT offset, run_id, stream, content, occurred_at
         FROM run_logs
         WHERE run_id = ? AND offset > ?
         ORDER BY offset ASC
         LIMIT ?`,
      )
      .all(runId, afterOffset, limit) as RunLogChunk[];
  }

  public saveArtifact(input: {
    taskId: string;
    runId: string;
    name: string;
    mediaType: string;
    content: string;
  }): ArtifactRecord {
    const id = `art_${crypto.randomBytes(6).toString('hex')}`;
    const sha256 = crypto.createHash('sha256').update(input.content, 'utf8').digest('hex');
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO artifacts (id, task_id, run_id, name, media_type, content, sha256, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.taskId, input.runId, input.name, input.mediaType, input.content, sha256, now);
    return {
      id,
      task_id: input.taskId,
      run_id: input.runId,
      name: input.name,
      media_type: input.mediaType,
      content: input.content,
      sha256,
      created_at: now,
    };
  }

  public listArtifacts(taskId?: string): ArtifactRecord[] {
    if (taskId) {
      return this.db
        .prepare('SELECT * FROM artifacts WHERE task_id = ? ORDER BY created_at DESC')
        .all(taskId) as ArtifactRecord[];
    }
    return this.db.prepare('SELECT * FROM artifacts ORDER BY created_at DESC LIMIT 50').all() as ArtifactRecord[];
  }

  public completeRun(
    runId: string,
    outcome: { status: 'succeeded' | 'failed' | 'cancelled'; exitCode: number | null; errorMessage?: string | null; outputText?: string },
  ): { run: RunRecord; unlockedTaskIds: string[]; events: EventEnvelope[] } {
    return this.inTransaction(() => {
      const current = this.getRun(runId);
      if (!current) throw new Error('RUN_NOT_FOUND');

      const now = new Date().toISOString();
      this.db
        .prepare(
          `UPDATE runs
           SET status = ?, exit_code = ?, error_message = ?, finished_at = ?
           WHERE id = ?`,
        )
        .run(outcome.status, outcome.exitCode, outcome.errorMessage ?? null, now, runId);

      this.db
        .prepare(`UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?`)
        .run(outcome.status, now, current.task_id);

      if (outcome.status === 'succeeded' && outcome.outputText !== undefined) {
        this.saveArtifact({
          taskId: current.task_id,
          runId,
          name: 'output.md',
          mediaType: 'text/markdown',
          content: outcome.outputText,
        });
      }

      const events: EventEnvelope[] = [
        this.appendEvent({
          type: 'run.finished',
          subject: { type: 'run', id: runId },
          payload: { task_id: current.task_id, status: outcome.status, exit_code: outcome.exitCode },
        }),
      ];

      const unlockedTaskIds: string[] = [];
      if (outcome.status === 'failed' || outcome.status === 'cancelled') {
        events.push(...this.propagateTaskTerminalState(current.task_id, outcome.status));
      } else if (outcome.status === 'succeeded') {
        const unlocked = this.unlockDownstreamTasks(current.task_id);
        unlockedTaskIds.push(...unlocked.unlockedQueueableIds);
        events.push(...unlocked.events);
      }

      return { run: this.getRun(runId)!, unlockedTaskIds, events };
    });
  }

  private propagateTaskTerminalState(failedTaskId: string, reasonStatus: 'failed' | 'cancelled'): EventEnvelope[] {
    const failedTask = this.getTask(failedTaskId);
    const events: EventEnvelope[] = [];
    const queue = [failedTaskId];
    const seen = new Set<string>();

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const children = this.db
        .prepare('SELECT task_id FROM task_edges WHERE depends_on_task_id = ?')
        .all(curr) as Array<{ task_id: string }>;

      for (const ch of children) {
        if (seen.has(ch.task_id)) continue;
        seen.add(ch.task_id);
        const childTask = this.getTask(ch.task_id);
        if (!childTask || childTask.status === 'succeeded' || childTask.status === 'cancelled') continue;

        const reason = `上游依赖任务「${failedTask?.title ?? failedTaskId}」${reasonStatus === 'failed' ? '执行失败' : '已取消'}`;
        this.db
          .prepare(`UPDATE tasks SET status = 'blocked', blocked_reason = ?, updated_at = ? WHERE id = ?`)
          .run(reason, new Date().toISOString(), ch.task_id);

        events.push(
          this.appendEvent({
            type: 'task.changed',
            subject: { type: 'task', id: ch.task_id },
            payload: { status: 'blocked', blocked_reason: reason },
          }),
        );
        queue.push(ch.task_id);
      }
    }
    return events;
  }

  private unlockDownstreamTasks(succeededTaskId: string): { unlockedQueueableIds: string[]; events: EventEnvelope[] } {
    const children = this.db
      .prepare('SELECT task_id FROM task_edges WHERE depends_on_task_id = ?')
      .all(succeededTaskId) as Array<{ task_id: string }>;

    const unlockedQueueableIds: string[] = [];
    const events: EventEnvelope[] = [];

    for (const ch of children) {
      const childTask = this.getTask(ch.task_id);
      if (!childTask || childTask.status !== 'blocked') continue;

      const deps = childTask.depends_on.map((id) => this.getTask(id)!);
      if (deps.every((d) => d.status === 'succeeded')) {
        const now = new Date().toISOString();
        if (childTask.require_approval && !this.hasValidApproval(childTask.id, childTask.operation_digest)) {
          const agent = this.getAgent(childTask.agent_id)!;
          this.db
            .prepare(`UPDATE tasks SET status = 'awaiting_approval', blocked_reason = NULL, updated_at = ? WHERE id = ?`)
            .run(now, childTask.id);
          const created = this.ensurePendingApproval(
            childTask.id,
            childTask.revision,
            agent,
            childTask.working_dir,
            childTask.title,
            childTask.operation_digest,
          );
          events.push(created.event);
        } else {
          this.db
            .prepare(`UPDATE tasks SET status = 'queued', blocked_reason = NULL, updated_at = ? WHERE id = ?`)
            .run(now, childTask.id);
          unlockedQueueableIds.push(childTask.id);
        }

        events.push(
          this.appendEvent({
            type: 'task.changed',
            subject: { type: 'task', id: childTask.id },
            payload: { status: this.getTask(childTask.id)?.status },
          }),
        );
      }
    }

    return { unlockedQueueableIds, events };
  }

  /**
   * A08: On startup after an unexpected crash, any runs that were in-flight are moved to 'reconciling'
   * instead of being blindly re-executed.
   */
  public reconcileInFlightRunsOnStartup(): number {
    return this.inTransaction(() => {
      const inFlight = this.db
        .prepare(`SELECT id, task_id FROM runs WHERE status IN ('starting', 'running', 'cancelling')`)
        .all() as Array<{ id: string; task_id: string }>;

      const now = new Date().toISOString();
      for (const r of inFlight) {
        this.db
          .prepare(
            `UPDATE runs
             SET status = 'reconciling', error_message = '服务重启前未收到终态回执，已进入人工核查状态，避免重复执行'
             WHERE id = ?`,
          )
          .run(r.id);
        this.db
          .prepare(`UPDATE tasks SET status = 'reconciling', updated_at = ? WHERE id = ?`)
          .run(now, r.task_id);
      }
      return inFlight.length;
    });
  }

  public resolveReconcilingRun(
    runId: string,
    resolution: 'failed' | 'cancelled',
  ): { run: RunRecord; events: EventEnvelope[] } | null {
    const run = this.getRun(runId);
    if (!run || run.status !== 'reconciling') return null;
    const done = this.completeRun(runId, {
      status: resolution,
      exitCode: null,
      errorMessage: `人工核查确认为 ${resolution}`,
    });
    return { run: done.run, events: done.events };
  }

  public countActiveRuns(): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as c FROM runs WHERE status IN ('starting', 'running', 'cancelling')`)
      .get() as { c: number };
    return row.c;
  }

  public countTasksCompletedToday(): number {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const row = this.db
      .prepare(`SELECT COUNT(*) as c FROM tasks WHERE status = 'succeeded' AND updated_at >= ?`)
      .get(since) as { c: number };
    return row.c;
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
