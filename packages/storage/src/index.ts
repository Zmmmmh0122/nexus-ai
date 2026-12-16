import { isDeepStrictEqual } from 'node:util';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import {
  DEFAULT_DASHBOARD_CARDS,
  portableConfiguration,
  type Configuration,
  type ImportSummary,
  type CleanupSummary,
  STANDARD_WORKSPACE_DOCS,
  type AgentCapabilities,
  type AgentDriverType,
  type AgentRecord,
  type AgentStatus,
  type ApprovalRecord,
  type ArtifactRecord,
  type AutomationActionKind,
  type AutomationRuleRecord,
  type AutomationRunRecord,
  type AutomationRunStatus,
  type AutomationTriggerKind,
  type CatchUpPolicy,
  type ChargeRecord,
  type ClientKind,
  type ClientRecord,
  type CompanyTelemetrySummary,
  type ConnectionCapabilities,
  type ConnectionRecord,
  type ContextManifestRecord,
  type CreateAutomationRuleInput,
  type CreateChargeInput,
  type CreateContextManifestInput,
  type CreatePromptInput,
  type CreateQuotaSnapshotInput,
  type CreateWorkspaceInput,
  type CurrencyCostSummary,
  type EventEnvelope,
  type EventType,
  type Measurement,
  type ModelCatalogRecord,
  type ModelCategory,
  type ModelTaskScenario,
  type NotificationRecord,
  type PairingRequestRecord,
  type PriceVersion,
  type PromptCategory,
  type PromptRecord,
  type PromptVersionRecord,
  type ProviderId,
  type QuotaSnapshotRecord,
  type RunLogChunk,
  type RunRecord,
  type RunStatus,
  type Settings,
  type TaskPriority,
  type TaskRecord,
  type TaskStatus,
  type TelemetryDashboardData,
  type TimeRange,
  type TokenSemantics,
  type UpdateAutomationRuleInput,
  type UpdatePromptInput,
  type UpdateSettingsInput,
  type UpsertModelInput,
  type UsageFactInput,
  type UsageSummary,
  type WorkspaceDocRecord,
  type WorkspaceFileEntry,
  type WorkspaceRecord,
} from '@nexus-ai/contracts';

export const CURRENT_SCHEMA_VERSION = 7;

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
  {
    version: 4,
    name: 'v0_4_intelligence_center',
    sql: `
      CREATE TABLE IF NOT EXISTS models_catalog (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        model_id TEXT NOT NULL,
        display_name TEXT NOT NULL,
        category TEXT NOT NULL,
        context_window INTEGER NOT NULL,
        max_output_tokens INTEGER NOT NULL,
        supports_vision INTEGER NOT NULL DEFAULT 0,
        supports_tools INTEGER NOT NULL DEFAULT 1,
        supports_reasoning INTEGER NOT NULL DEFAULT 0,
        input_per_1m REAL NOT NULL,
        output_per_1m REAL NOT NULL,
        cache_read_per_1m REAL,
        currency TEXT NOT NULL DEFAULT 'USD',
        recommended_scenarios_json TEXT NOT NULL,
        is_custom INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        updated_at TEXT NOT NULL,
        UNIQUE (provider, model_id)
      );

      CREATE TABLE IF NOT EXISTS task_model_bindings (
        scenario TEXT PRIMARY KEY,
        model_catalog_id TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS prompts (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        tags_json TEXT NOT NULL DEFAULT '[]',
        shortcut TEXT,
        is_favorite INTEGER NOT NULL DEFAULT 0,
        shared_with_extension INTEGER NOT NULL DEFAULT 1,
        target_model_family TEXT NOT NULL DEFAULT 'general',
        latest_version INTEGER NOT NULL DEFAULT 1,
        usage_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS prompt_versions (
        id TEXT PRIMARY KEY,
        prompt_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        content TEXT NOT NULL,
        variables_json TEXT NOT NULL,
        change_note TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (prompt_id, version)
      );

      CREATE INDEX IF NOT EXISTS idx_prompt_versions_lookup ON prompt_versions (prompt_id, version DESC);
    `,
  },
  {
    version: 5,
    name: 'v0_4_2_company_attribution_and_nextgen_pricing',
    sql: `
      UPDATE usage_facts SET provider = 'anthropic' WHERE lower(model) LIKE '%claude%';
      UPDATE usage_facts SET provider = 'google' WHERE lower(model) LIKE '%gemini%';
      UPDATE usage_facts SET provider = 'openai' WHERE lower(model) LIKE 'gpt-%' OR lower(model) LIKE 'o1%' OR lower(model) LIKE 'o3%' OR lower(model) LIKE 'o4%';
      UPDATE usage_facts SET provider = 'deepseek' WHERE lower(model) LIKE '%deepseek%';
      UPDATE settings SET dashboard_time_range = '7d' WHERE id = 1 AND version = 1;
    `,
  },
  {
    version: 6,
    name: 'v0_4_3_upgrade_models_catalog_to_current_gen',
    sql: `
      DELETE FROM models_catalog WHERE is_custom = 0;
    `,
  },
  {
    version: 7,
    name: 'v0_5_workspaces_and_automations',
    sql: `
      ALTER TABLE tasks ADD COLUMN workspace_id TEXT;
      ALTER TABLE tasks ADD COLUMN context_manifest_id TEXT;

      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        root_path TEXT NOT NULL UNIQUE,
        description TEXT,
        tech_stack_json TEXT NOT NULL DEFAULT '[]',
        git_branch TEXT,
        completed_items INTEGER NOT NULL DEFAULT 0,
        pending_items INTEGER NOT NULL DEFAULT 0,
        progress_percent REAL NOT NULL DEFAULT 0,
        latest_manifest_version INTEGER NOT NULL DEFAULT 0,
        last_indexed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workspace_documents (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        doc_name TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        exists_on_disk INTEGER NOT NULL DEFAULT 0,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        sha256 TEXT,
        content TEXT,
        last_modified_at TEXT,
        indexed_at TEXT NOT NULL,
        UNIQUE (workspace_id, doc_name)
      );

      CREATE INDEX IF NOT EXISTS idx_workspace_docs_ws ON workspace_documents (workspace_id);

      CREATE TABLE IF NOT EXISTS context_manifests (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        included_docs_json TEXT NOT NULL,
        bundle_content TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        token_estimate INTEGER NOT NULL,
        authorized_agents_json TEXT NOT NULL DEFAULT '["*"]',
        created_at TEXT NOT NULL,
        UNIQUE (workspace_id, version)
      );

      CREATE TABLE IF NOT EXISTS automation_rules (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        enabled INTEGER NOT NULL DEFAULT 1,
        trigger_kind TEXT NOT NULL,
        trigger_config_json TEXT NOT NULL DEFAULT '{}',
        action_kind TEXT NOT NULL,
        action_config_json TEXT NOT NULL DEFAULT '{}',
        require_approval INTEGER NOT NULL DEFAULT 0,
        catch_up_policy TEXT NOT NULL DEFAULT 'run_once',
        cooldown_minutes INTEGER NOT NULL DEFAULT 60,
        last_run_at TEXT,
        next_run_at TEXT,
        last_status TEXT NOT NULL DEFAULT 'idle',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS automation_runs (
        id TEXT PRIMARY KEY,
        rule_id TEXT NOT NULL,
        rule_name TEXT NOT NULL,
        trigger_source TEXT NOT NULL,
        dedup_key TEXT NOT NULL,
        status TEXT NOT NULL,
        summary TEXT NOT NULL,
        report_markdown TEXT,
        related_task_id TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_automation_runs_dedup ON automation_runs (rule_id, dedup_key, status);
      CREATE INDEX IF NOT EXISTS idx_automation_runs_time ON automation_runs (started_at DESC);

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        severity TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        report_markdown TEXT,
        is_read INTEGER NOT NULL DEFAULT 0,
        source_rule_id TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications (is_read, created_at DESC);
    `,
  },
];

const DEFAULT_PRICES: Array<Omit<PriceVersion, 'id'>> = [
  { provider: 'openai', model: 'gpt-6.3', currency: 'USD', input_per_1m: 2.5, output_per_1m: 10.0, cache_read_per_1m: 0.5, effective_from: '2025-01-01T00:00:00Z', source_label: 'OpenAI Reference Pricing' },
  { provider: 'openai', model: 'gpt-6.2', currency: 'USD', input_per_1m: 2.0, output_per_1m: 8.0, cache_read_per_1m: 0.4, effective_from: '2025-01-01T00:00:00Z', source_label: 'OpenAI Reference Pricing' },
  { provider: 'openai', model: 'gpt-6', currency: 'USD', input_per_1m: 2.5, output_per_1m: 10.0, cache_read_per_1m: 0.5, effective_from: '2025-01-01T00:00:00Z', source_label: 'OpenAI Reference Pricing' },
  { provider: 'openai', model: 'gpt-5', currency: 'USD', input_per_1m: 2.0, output_per_1m: 8.0, cache_read_per_1m: 0.4, effective_from: '2025-01-01T00:00:00Z', source_label: 'OpenAI Reference Pricing' },
  { provider: 'openai', model: 'gpt-4o', currency: 'USD', input_per_1m: 2.5, output_per_1m: 10.0, cache_read_per_1m: 1.25, effective_from: '2025-01-01T00:00:00Z', source_label: 'OpenAI Public Pricing' },
  { provider: 'openai', model: 'gpt-4o-mini', currency: 'USD', input_per_1m: 0.15, output_per_1m: 0.6, cache_read_per_1m: 0.075, effective_from: '2025-01-01T00:00:00Z', source_label: 'OpenAI Public Pricing' },
  { provider: 'openai', model: 'gpt-4.1', currency: 'USD', input_per_1m: 2.0, output_per_1m: 8.0, cache_read_per_1m: 0.5, effective_from: '2025-04-01T00:00:00Z', source_label: 'OpenAI Public Pricing' },
  { provider: 'openai', model: 'o3', currency: 'USD', input_per_1m: 2.0, output_per_1m: 8.0, cache_read_per_1m: 0.5, effective_from: '2025-04-01T00:00:00Z', source_label: 'OpenAI Public Pricing' },
  { provider: 'anthropic', model: 'claude-opus-5', currency: 'USD', input_per_1m: 5.0, output_per_1m: 25.0, cache_read_per_1m: 0.5, effective_from: '2025-05-01T00:00:00Z', source_label: 'Anthropic Reference Pricing' },
  { provider: 'anthropic', model: 'claude-3-7-sonnet', currency: 'USD', input_per_1m: 3.0, output_per_1m: 15.0, cache_read_per_1m: 0.3, effective_from: '2025-02-01T00:00:00Z', source_label: 'Anthropic Public Pricing' },
  { provider: 'anthropic', model: 'claude-sonnet-4', currency: 'USD', input_per_1m: 3.0, output_per_1m: 15.0, cache_read_per_1m: 0.3, effective_from: '2025-05-01T00:00:00Z', source_label: 'Anthropic Public Pricing' },
  { provider: 'anthropic', model: 'claude-opus-4', currency: 'USD', input_per_1m: 15.0, output_per_1m: 75.0, cache_read_per_1m: 1.5, effective_from: '2025-05-01T00:00:00Z', source_label: 'Anthropic Public Pricing' },
  { provider: 'google', model: 'gemini-4-carbon', currency: 'USD', input_per_1m: 2.5, output_per_1m: 15.0, cache_read_per_1m: 0.5, effective_from: '2025-04-01T00:00:00Z', source_label: 'Google Gemini Reference Pricing' },
  { provider: 'google', model: 'gemini-4-neon', currency: 'USD', input_per_1m: 1.25, output_per_1m: 10.0, cache_read_per_1m: 0.31, effective_from: '2025-04-01T00:00:00Z', source_label: 'Google Gemini Reference Pricing' },
  { provider: 'google', model: 'gemini-4-hydrogen', currency: 'USD', input_per_1m: 0.3, output_per_1m: 1.2, cache_read_per_1m: 0.075, effective_from: '2025-04-01T00:00:00Z', source_label: 'Google Gemini Reference Pricing' },
  { provider: 'google', model: 'gemini-2.5-pro', currency: 'USD', input_per_1m: 1.25, output_per_1m: 10.0, cache_read_per_1m: 0.31, effective_from: '2025-04-01T00:00:00Z', source_label: 'Google Gemini API Pricing' },
  { provider: 'google', model: 'gemini-2.5-flash', currency: 'USD', input_per_1m: 0.15, output_per_1m: 0.6, cache_read_per_1m: 0.0375, effective_from: '2025-04-01T00:00:00Z', source_label: 'Google Gemini API Pricing' },
  { provider: 'deepseek', model: 'deepseek-v4', currency: 'USD', input_per_1m: 0.27, output_per_1m: 1.1, cache_read_per_1m: 0.07, effective_from: '2025-01-01T00:00:00Z', source_label: 'DeepSeek Reference Pricing' },
  { provider: 'deepseek', model: 'deepseek-chat', currency: 'USD', input_per_1m: 0.27, output_per_1m: 1.1, cache_read_per_1m: 0.07, effective_from: '2025-01-01T00:00:00Z', source_label: 'DeepSeek Public Pricing' },
  { provider: 'deepseek', model: 'deepseek-reasoner', currency: 'USD', input_per_1m: 0.55, output_per_1m: 2.19, cache_read_per_1m: 0.14, effective_from: '2025-01-01T00:00:00Z', source_label: 'DeepSeek Public Pricing' },
];

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function extractPromptVariables(content: string): string[] {
  const found = new Set<string>();
  const regex = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    if (match[1]) found.add(match[1]);
  }
  return Array.from(found);
}

export function renderPromptVariables(content: string, values: Record<string, string>): string {
  return content.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_full, key: string) => {
    return Object.prototype.hasOwnProperty.call(values, key) ? values[key]! : `{{${key}}}`;
  });
}

export function optimizePromptLocally(
  draft: string,
  targetFamily: 'general' | 'claude' | 'gpt' | 'gemini' | 'reasoning',
): { optimized: string; improvements: string[] } {
  const trimmed = draft.trim();
  const existingVars = extractPromptVariables(trimmed);
  const improvements: string[] = [];

  let body = trimmed;
  if (existingVars.length === 0) {
    body += '\n\n输入上下文：\n{{input_context}}';
    improvements.push('自动补充了显式变量插槽 {{input_context}}，便于复用与安全注入');
  }

  let optimized = body;
  if (targetFamily === 'claude') {
    optimized = `<role>\n你是一名严谨的资深技术专家，仅依据提供的事实与约束作答。\n</role>\n\n<task>\n${body}\n</task>\n\n<output_contract>\n1. 先给出结论摘要，再列出分步依据。\n2. 证据不足之处明确标注「未知」，禁止猜测。\n</output_contract>`;
    improvements.push('采用 Claude 偏好的 XML 结构标签 (<role> / <task> / <output_contract>) 强化指令边界');
  } else if (targetFamily === 'reasoning') {
    optimized = `### 目标任务\n${body}\n\n### 推理与验收约束\n- 请验证所有边界条件与反例。\n- 区分「确定事实」与「推导假设」。\n- 最终输出使用清晰的 Markdown 小节与核查清单。`;
    improvements.push('针对推理模型 (o3 / DeepSeek-R1) 精简了冗余角色铺垫，强化边界条件与验收约束');
  } else {
    optimized = `## 角色与目标\n请高质量完成以下任务，保持结构清晰、结论可验证：\n\n## 任务详情\n${body}\n\n## 输出格式要求\n- 使用结构化 Markdown 标题与要点列表。\n- 明确列出关键假设、具体方案与下一步可执行项。`;
    improvements.push('补全了清晰的目标边界与结构化 Markdown 输出契约');
  }

  return { optimized, improvements };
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
  if (range === 'all') return '2000-01-01T00:00:00.000Z';
  const now = Date.now();
  const ms = range === '24h' ? 24 * 3600 * 1000 : range === '7d' ? 7 * 24 * 3600 * 1000 : 30 * 24 * 3600 * 1000;
  return new Date(now - ms).toISOString();
}

export function normalizeModelFamily(model: string): string {
  // Collapse effort/tier suffixes so models group cleanly like Image 2:
  // gemini-4-carbon-high -> gemini-4-carbon, claude-opus-5-5-high -> claude-opus-5-5
  return model
    .replace(/-(tiered-high|tiered-medium|tiered-low|high|medium|low)$/i, '')
    .replace(/-\d{8}$/, '');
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
    // V0.5 may have left an unclaimed token here. The column now holds a marker only.
    this.db.exec("UPDATE pairing_requests SET issued_token_once = 'pending' WHERE issued_token_once LIKE 'nx_%'");

    this.dataGeneration = this.ensureMeta('data_generation', `gen_${crypto.randomBytes(8).toString('hex')}`);
    this.ensureDefaultSettings();
    this.ensureDefaultPrices();
    this.ensureDefaultModelsCatalog();
    this.ensureDefaultPrompts();
    this.ensureDefaultAutomationRules();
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
    const checkStmt = this.db.prepare('SELECT id FROM price_versions WHERE provider = ? AND model = ? LIMIT 1');
    const insertStmt = this.db.prepare(
      `INSERT INTO price_versions (
        id, provider, model, currency, input_per_1m, output_per_1m, cache_read_per_1m, effective_from, source_label
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const p of DEFAULT_PRICES) {
      const exists = checkStmt.get(p.provider, p.model);
      if (!exists) {
        insertStmt.run(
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
  }

  private ensureDefaultModelsCatalog(): void {
    const row = this.db.prepare('SELECT COUNT(*) as c FROM models_catalog WHERE is_custom = 0').get() as { c: number };
    if (row.c > 0) return;

    const seeds: Array<{
      id: string;
      provider: string;
      model_id: string;
      display_name: string;
      category: ModelCategory;
      ctx: number;
      maxOut: number;
      vision: number;
      tools: number;
      reasoning: number;
      inPrice: number;
      outPrice: number;
      cachePrice: number | null;
      scenarios: ModelTaskScenario[];
      notes: string;
    }> = [
      {
        id: 'mdl_gpt_6_3_astra',
        provider: 'openai',
        model_id: 'gpt-6.3-astra',
        display_name: 'GPT-6.3 Astra',
        category: 'flagship',
        ctx: 400000,
        maxOut: 128000,
        vision: 1,
        tools: 1,
        reasoning: 1,
        inPrice: 2.5,
        outPrice: 10.0,
        cachePrice: 0.5,
        scenarios: ['coding', 'architecture', 'reasoning', 'multimodal'],
        notes: 'OpenAI 新一代主力工程与智能体旗舰模型（Codex 默认主力）。',
      },
      {
        id: 'mdl_gpt_6_2_sol',
        provider: 'openai',
        model_id: 'gpt-6.2-sol',
        display_name: 'GPT-6.2 Sol',
        category: 'reasoning',
        ctx: 400000,
        maxOut: 128000,
        vision: 1,
        tools: 1,
        reasoning: 1,
        inPrice: 2.0,
        outPrice: 8.0,
        cachePrice: 0.4,
        scenarios: ['reasoning', 'architecture', 'research'],
        notes: '深度逻辑推演、复杂系统重构与算法验证模型。',
      },
      {
        id: 'mdl_gpt_6_2_astra',
        provider: 'openai',
        model_id: 'gpt-6.2-astra',
        display_name: 'GPT-6.2 Astra',
        category: 'coding',
        ctx: 400000,
        maxOut: 64000,
        vision: 1,
        tools: 1,
        reasoning: 1,
        inPrice: 2.0,
        outPrice: 8.0,
        cachePrice: 0.4,
        scenarios: ['coding', 'writing', 'fast_qa'],
        notes: '高吞吐全栈开发与多步工具调用模型。',
      },
      {
        id: 'mdl_gemini_4_carbon',
        provider: 'google',
        model_id: 'gemini-4-carbon',
        display_name: 'Gemini 4 Carbon',
        category: 'flagship',
        ctx: 2000000,
        maxOut: 131072,
        vision: 1,
        tools: 1,
        reasoning: 1,
        inPrice: 2.5,
        outPrice: 15.0,
        cachePrice: 0.5,
        scenarios: ['architecture', 'reasoning', 'coding', 'multimodal'],
        notes: 'Google Gemini 4 旗舰重型推理与大规模代码库分析模型（2M 上下文）。',
      },
      {
        id: 'mdl_gemini_4_neon',
        provider: 'google',
        model_id: 'gemini-4-neon',
        display_name: 'Gemini 4 Neon',
        category: 'coding',
        ctx: 2000000,
        maxOut: 65536,
        vision: 1,
        tools: 1,
        reasoning: 1,
        inPrice: 1.25,
        outPrice: 10.0,
        cachePrice: 0.31,
        scenarios: ['coding', 'research', 'multimodal', 'writing'],
        notes: 'Gemini 4 高性价比全能主力，兼顾响应速度与深度多模态理解。',
      },
      {
        id: 'mdl_gemini_4_hydrogen',
        provider: 'google',
        model_id: 'gemini-4-hydrogen',
        display_name: 'Gemini 4 Hydrogen',
        category: 'fast',
        ctx: 1000000,
        maxOut: 65536,
        vision: 1,
        tools: 1,
        reasoning: 1,
        inPrice: 0.3,
        outPrice: 1.2,
        cachePrice: 0.075,
        scenarios: ['fast_qa', 'coding', 'multimodal'],
        notes: '极速低延迟分层推理模型，适合高频子任务与并行检索。',
      },
      {
        id: 'mdl_claude_opus_5_5',
        provider: 'anthropic',
        model_id: 'claude-opus-5-5',
        display_name: 'Claude Opus 5.5',
        category: 'flagship',
        ctx: 500000,
        maxOut: 64000,
        vision: 1,
        tools: 1,
        reasoning: 1,
        inPrice: 5.0,
        outPrice: 25.0,
        cachePrice: 0.5,
        scenarios: ['architecture', 'coding', 'reasoning', 'writing'],
        notes: 'Anthropic 旗舰架构设计、复杂代码审查与长程自主智能体模型。',
      },
      {
        id: 'mdl_claude_sonnet_5_5',
        provider: 'anthropic',
        model_id: 'claude-sonnet-5-5',
        display_name: 'Claude Sonnet 5.5',
        category: 'coding',
        ctx: 500000,
        maxOut: 64000,
        vision: 1,
        tools: 1,
        reasoning: 1,
        inPrice: 3.0,
        outPrice: 15.0,
        cachePrice: 0.3,
        scenarios: ['coding', 'writing', 'research'],
        notes: '高频代码工程、前端交互实现与多工具编排主力。',
      },
      {
        id: 'mdl_deepseek_v4_pro',
        provider: 'deepseek',
        model_id: 'deepseek-v4-pro',
        display_name: 'DeepSeek V4 Pro',
        category: 'reasoning',
        ctx: 128000,
        maxOut: 32768,
        vision: 0,
        tools: 1,
        reasoning: 1,
        inPrice: 0.55,
        outPrice: 2.19,
        cachePrice: 0.14,
        scenarios: ['reasoning', 'coding', 'architecture'],
        notes: '新一代高性价比深度推理与代码工程模型。',
      },
      {
        id: 'mdl_deepseek_v4_flash',
        provider: 'deepseek',
        model_id: 'deepseek-v4-flash',
        display_name: 'DeepSeek V4 Flash',
        category: 'fast',
        ctx: 128000,
        maxOut: 32768,
        vision: 0,
        tools: 1,
        reasoning: 0,
        inPrice: 0.27,
        outPrice: 1.1,
        cachePrice: 0.07,
        scenarios: ['fast_qa', 'coding', 'writing'],
        notes: '极速低成本日常编码、重构与双语写作模型。',
      },
    ];

    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      `INSERT OR IGNORE INTO models_catalog (
        id, provider, model_id, display_name, category, context_window, max_output_tokens,
        supports_vision, supports_tools, supports_reasoning, input_per_1m, output_per_1m,
        cache_read_per_1m, currency, recommended_scenarios_json, is_custom, notes, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'USD', ?, 0, ?, ?)`,
    );

    for (const s of seeds) {
      stmt.run(
        s.id,
        s.provider,
        s.model_id,
        s.display_name,
        s.category,
        s.ctx,
        s.maxOut,
        s.vision,
        s.tools,
        s.reasoning,
        s.inPrice,
        s.outPrice,
        s.cachePrice,
        JSON.stringify(s.scenarios),
        s.notes,
        now,
      );
    }
  }

  private ensureDefaultPrompts(): void {
    const row = this.db.prepare('SELECT COUNT(*) as c FROM prompts').get() as { c: number };
    if (row.c > 0) return;

    const seeds: Array<{
      id: string;
      title: string;
      category: PromptCategory;
      tags: string[];
      shortcut: string;
      family: 'general' | 'claude' | 'gpt' | 'gemini' | 'reasoning';
      content: string;
    }> = [
      {
        id: 'prm_code_review',
        title: '深度代码审查与安全边界核查',
        category: 'coding',
        tags: ['code-review', 'security', 'typescript'],
        shortcut: '/review',
        family: 'claude',
        content: `<role>\n你是一名首席软件工程师与安全审计员。\n</role>\n\n<task>\n请审查以下 {{language}} 代码变更，重点关注：\n1. 权限与输入校验漏洞\n2. 并发竞态与错误处理遗漏\n3. 可维护性与边界条件\n\n代码内容：\n{{code_diff}}\n</task>\n\n<output_contract>\n按「严重问题 / 建议改进 / 验证测试点」三节输出，每项引用具体代码位置。\n</output_contract>`,
      },
      {
        id: 'prm_tech_research',
        title: '多源技术调研与证据对比综述',
        category: 'research',
        tags: ['research', 'comparison'],
        shortcut: '/research',
        family: 'gemini',
        content: `请针对主题「{{topic}}」进行系统性技术调研（应用场景：{{use_case}}）。\n\n要求：\n1. 对比至少 3 种主流方案的核心原理、生态成熟度与维护成本。\n2. 明确区分「已证实的官方特性」与「推断/待验证项」。\n3. 给出基于 {{use_case}} 的选型建议矩阵。`,
      },
      {
        id: 'prm_feynman_learn',
        title: '费曼渐进式概念拆解与自测',
        category: 'learning',
        tags: ['learning', 'mental-model'],
        shortcut: '/learn',
        family: 'general',
        content: `我想深入掌握「{{concept}}」（我当前的背景：{{background}}）。\n\n请按以下四步讲解：\n1. 一句话直觉类比（避免堆砌术语）\n2. 核心机制与底层不变量拆解\n3. 最常见的 3 个理解误区\n4. 出 2 道贴近实战的思考题检验我的理解（先不要给答案）。`,
      },
      {
        id: 'prm_adr_analysis',
        title: '架构决策分析 (ADR) 与权衡推演',
        category: 'analysis',
        tags: ['architecture', 'adr', 'tradeoffs'],
        shortcut: '/adr',
        family: 'reasoning',
        content: `我们需要在项目中就「{{decision_topic}}」做出技术决策。\n当前约束条件：{{constraints}}\n\n请按 ADR 规范输出：\n- 背景与核心矛盾\n- 备选方案 A / B / C 的收益、代价与失效边界\n- 推荐方案及未来触发复议的量化条件。`,
      },
      {
        id: 'prm_release_doc',
        title: '高信息密度技术文档与发布说明撰写',
        category: 'writing',
        tags: ['documentation', 'changelog'],
        shortcut: '/doc',
        family: 'gpt',
        content: `请将以下开发变更草稿整理为面向{{audience}}的专业文档：\n\n原始草稿：\n{{raw_notes}}\n\n写作规范：\n- 删除空洞修饰词，保持客观、准确、高信息密度\n- 区分「新增能力」「行为变更」与「已知限制」\n- 附带可直接复制的快速验证示例。`,
      },
    ];

    const now = new Date().toISOString();
    const pStmt = this.db.prepare(
      `INSERT INTO prompts (
        id, title, category, tags_json, shortcut, is_favorite,
        shared_with_extension, target_model_family, latest_version, usage_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, 1, ?, 1, 0, ?, ?)`,
    );
    const vStmt = this.db.prepare(
      `INSERT INTO prompt_versions (
        id, prompt_id, version, content, variables_json, change_note, created_at
      ) VALUES (?, ?, 1, ?, ?, '内置初始模板', ?)`,
    );

    for (const s of seeds) {
      const vars = extractPromptVariables(s.content);
      pStmt.run(s.id, s.title, s.category, JSON.stringify(s.tags), s.shortcut, s.family, now, now);
      vStmt.run(`prv_${crypto.randomBytes(5).toString('hex')}`, s.id, s.content, JSON.stringify(vars), now);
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
    // Nested repository operations share the caller's atomic unit of work.
    if (this.db.isTransaction) return fn();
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

  public rotateClientToken(clientId: string, token: string, scopes?: string[]): void {
    if (scopes) {
      this.db
        .prepare(
          `UPDATE clients
           SET token_hash = ?, scopes_json = ?, status = 'active', last_seen_at = ?
           WHERE client_id = ?`,
        )
        .run(hashToken(token), JSON.stringify(scopes), new Date().toISOString(), clientId);
      return;
    }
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
      const { client } = this.registerClient({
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
        .run(client.client_id, 'pending', pairingId);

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
        .prepare('SELECT status, expires_at, issued_client_id, issued_token_once FROM pairing_requests WHERE pairing_id = ?')
        .get(pairingId) as
        | { status: string; expires_at: string; issued_client_id: string | null; issued_token_once: string | null }
        | undefined;
      if (!row) return null;
      if (row.status === 'approved' && row.issued_token_once === 'pending' && row.issued_client_id) {
        this.db.prepare('UPDATE pairing_requests SET issued_token_once = NULL WHERE pairing_id = ?').run(pairingId);
        if (row.expires_at < new Date().toISOString()) return { status: 'expired' };
        // Generate the bearer only at claim. A revoked client must never be reactivated.
        const token = 'nx_' + crypto.randomBytes(24).toString('hex');
        const result = this.db.prepare("UPDATE clients SET token_hash = ? WHERE client_id = ? AND status = 'active'")
          .run(hashToken(token), row.issued_client_id);
        if (!result.changes) return { status: 'revoked' };
        return { status: 'approved', client_id: row.issued_client_id, token };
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
  ): { snapshot: QuotaSnapshotRecord; event: EventEnvelope | null } {
    return this.inTransaction(() => {
      const observedAt = input.observed_at ?? new Date().toISOString();
      const dup = this.db
        .prepare(
          `SELECT id FROM quota_snapshots
           WHERE account_id = ? AND quota_scope = ? AND window_id = ? AND observed_at = ?
           LIMIT 1`,
        )
        .get(input.account_id, input.quota_scope, input.window_id, observedAt) as { id: string } | undefined;

      if (dup) {
        const all = this.listLatestQuotas();
        const existing = all.find((q) => q.id === dup.id) ?? all[0]!;
        return { snapshot: existing, event: null };
      }

      const id = `qta_${crypto.randomBytes(6).toString('hex')}`;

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

  public getTelemetryDashboard(range: TimeRange, providerFilter = 'all'): TelemetryDashboardData {
    const nowMs = Date.now();
    const sinceIso = rangeToSinceIso(range);
    const allFacts = this.db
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
    }>;

    const connections = this.listConnections();
    const quotas = this.listLatestQuotas(nowMs);

    // Compute per-company summaries across ALL facts in this time range so the 3 companies are ALWAYS separated & visible
    const companyMeta: Array<{
      id: CompanyTelemetrySummary['id'];
      name: string;
      subtitle: string;
    }> = [
      { id: 'openai', name: 'OpenAI · ChatGPT / Codex', subtitle: '本机 Codex / GPT 账号' },
      { id: 'google', name: 'Google · Gemini', subtitle: '本机 Gemini / Antigravity 账号' },
      { id: 'anthropic', name: 'Anthropic · Claude', subtitle: '本机 Claude / Claude Code 账号' },
      { id: 'deepseek', name: 'DeepSeek', subtitle: 'DeepSeek 模型调用' },
    ];

    const companies: CompanyTelemetrySummary[] = [];
    for (const cm of companyMeta) {
      const cFacts = allFacts.filter((f) => f.provider === cm.id);
      const isConnected = connections.some((c) => c.provider === cm.id && c.status === 'connected') || cFacts.length > 0;
      if (cm.id === 'deepseek' && cFacts.length === 0 && !isConnected) continue;

      let totalTok = 0;
      let inDisplay = 0;
      let outDisplay = 0;
      let cacheDisplay = 0;
      let costMicros = 0;
      const modelCounts = new Map<string, number>();

      for (const f of cFacts) {
        const sem = JSON.parse(f.token_semantics_json) as TokenSemantics;
        const effTotal = computeEffectiveTotalTokens(f.input_tokens, f.output_tokens, f.cache_tokens, sem);
        const inpWithCache =
          sem.cache === 'separate' ? (f.input_tokens ?? 0) + (f.cache_tokens ?? 0) : (f.input_tokens ?? 0);
        const out = f.output_tokens ?? 0;
        const cac = f.cache_tokens ?? 0;

        totalTok += effTotal;
        inDisplay += inpWithCache;
        outDisplay += out;
        cacheDisplay += cac;

        const est =
          f.cost_micros !== null && (!f.currency || f.currency === 'USD')
            ? f.cost_micros
            : (this.estimateFactCostMicros(f.provider, f.model, f.input_tokens, f.output_tokens, f.cache_tokens, sem) ?? 0);
        costMicros += est;

        const normModel = normalizeModelFamily(f.model);
        modelCounts.set(normModel, (modelCounts.get(normModel) ?? 0) + effTotal);
      }

      const cQuotas = quotas.filter((q) => q.provider === cm.id);
      const q5h = cQuotas.find((q) => q.window_id === '5h');
      const qWeekly = cQuotas.find((q) => q.window_id === 'weekly');

      const topModels = Array.from(modelCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([m]) => m);

      companies.push({
        id: cm.id,
        name: cm.name,
        subtitle: cm.subtitle,
        connected: isConnected,
        requests: cFacts.length,
        total_tokens: totalTok,
        input_tokens: inDisplay,
        output_tokens: outDisplay,
        cache_tokens: cacheDisplay,
        cache_hit_percent: inDisplay > 0 ? Number(((cacheDisplay / inDisplay) * 100).toFixed(1)) : 0,
        estimated_cost_usd: Number((costMicros / 1_000_000).toFixed(2)),
        quota_5h_percent: q5h?.percent_used ?? null,
        quota_weekly_percent: qWeekly?.percent_used ?? null,
        reset_at: qWeekly?.reset_at ?? q5h?.reset_at ?? null,
        top_models: topModels,
      });
    }

    // Filter facts for the main charts according to providerFilter
    const filteredFacts =
      providerFilter && providerFilter !== 'all'
        ? allFacts.filter((f) => f.provider === providerFilter)
        : allFacts;

    let startMs =
      range === 'all' && filteredFacts[0]
        ? Date.parse(filteredFacts[0].timestamp)
        : range === '24h'
          ? nowMs - 24 * 3600_000
          : range === '7d'
            ? nowMs - 7 * 24 * 3600_000
            : nowMs - 30 * 24 * 3600_000;

    if (!Number.isFinite(startMs) || startMs >= nowMs) {
      startMs = nowMs - 24 * 3600_000;
    }
    const spanMs = Math.max(3600_000, nowMs - startMs);

    // Sparklines (24 buckets)
    const SPARK_BUCKETS = 24;
    const reqSeries = new Array<number>(SPARK_BUCKETS).fill(0);
    const tokSeries = new Array<number>(SPARK_BUCKETS).fill(0);
    const costSeries = new Array<number>(SPARK_BUCKETS).fill(0);

    // Heatmap (36 cols x 7 rows = 252 chronological sub-slots, laid out col-major like GitHub/Telemetry heatmaps)
    const HM_COLS = 36;
    const HM_ROWS = 7;
    const HM_TOTAL = HM_COLS * HM_ROWS;
    const hmTokens = new Array<number>(HM_TOTAL).fill(0);
    const hmReqs = new Array<number>(HM_TOTAL).fill(0);
    const hmCost = new Array<number>(HM_TOTAL).fill(0);

    // Model Health Timeline (32 slots) & Distributions
    const HEALTH_SLOTS = 32;
    const modelAgg = new Map<
      string,
      {
        provider: string;
        requests: number;
        tokens: number;
        costMicros: number;
        slots: Array<'idle' | 'ok' | 'error'>;
      }
    >();

    let grandTotalTokens = 0;
    let grandInputDisplay = 0;
    let grandOutputDisplay = 0;
    let grandCacheDisplay = 0;
    let grandCostMicros = 0;

    for (const f of filteredFacts) {
      const ts = Date.parse(f.timestamp);
      const ratio = Number.isFinite(ts) ? Math.min(0.9999, Math.max(0, (ts - startMs) / spanMs)) : 0.9999;

      const sem = JSON.parse(f.token_semantics_json) as TokenSemantics;
      const effTotal = computeEffectiveTotalTokens(f.input_tokens, f.output_tokens, f.cache_tokens, sem);
      const inpWithCache =
        sem.cache === 'separate' ? (f.input_tokens ?? 0) + (f.cache_tokens ?? 0) : (f.input_tokens ?? 0);
      const out = f.output_tokens ?? 0;
      const cac = f.cache_tokens ?? 0;
      const estMicros =
        f.cost_micros !== null && (!f.currency || f.currency === 'USD')
          ? f.cost_micros
          : (this.estimateFactCostMicros(f.provider, f.model, f.input_tokens, f.output_tokens, f.cache_tokens, sem) ?? 0);

      grandTotalTokens += effTotal;
      grandInputDisplay += inpWithCache;
      grandOutputDisplay += out;
      grandCacheDisplay += cac;
      grandCostMicros += estMicros;

      const sIdx = Math.floor(ratio * SPARK_BUCKETS);
      reqSeries[sIdx] = (reqSeries[sIdx] ?? 0) + 1;
      tokSeries[sIdx] = (tokSeries[sIdx] ?? 0) + effTotal;
      costSeries[sIdx] = Number(((costSeries[sIdx] ?? 0) + estMicros / 1_000_000).toFixed(4));

      const hmIdx = Math.floor(ratio * HM_TOTAL);
      hmTokens[hmIdx] = (hmTokens[hmIdx] ?? 0) + effTotal;
      hmReqs[hmIdx] = (hmReqs[hmIdx] ?? 0) + 1;
      hmCost[hmIdx] = Number(((hmCost[hmIdx] ?? 0) + estMicros / 1_000_000).toFixed(4));

      const normModel = normalizeModelFamily(f.model);
      let mEntry = modelAgg.get(normModel);
      if (!mEntry) {
        mEntry = {
          provider: f.provider,
          requests: 0,
          tokens: 0,
          costMicros: 0,
          slots: new Array<'idle' | 'ok' | 'error'>(HEALTH_SLOTS).fill('idle'),
        };
        modelAgg.set(normModel, mEntry);
      }
      mEntry.requests += 1;
      mEntry.tokens += effTotal;
      mEntry.costMicros += estMicros;
      const hSlot = Math.floor(ratio * HEALTH_SLOTS);
      mEntry.slots[hSlot] = 'ok';
    }

    // Check failed runs in this window so error counts reflect real local runs
    const failedRunsRow = this.db
      .prepare(`SELECT COUNT(*) as c FROM runs WHERE status = 'failed' AND created_at >= ?`)
      .get(new Date(startMs).toISOString()) as { c: number };
    const failedCount = failedRunsRow?.c ?? 0;

    // Confirmed actual USD charges
    const chargeRow = this.db
      .prepare(`SELECT COALESCE(SUM(amount_micros), 0) as s FROM charges WHERE currency = 'USD' AND booked_at >= ?`)
      .get(new Date(startMs).toISOString()) as { s: number };
    const confirmedUsd = Number(((chargeRow?.s ?? 0) / 1_000_000).toFixed(2));

    // Build heatmap cells & 5 x-axis time labels
    const cells: TelemetryDashboardData['heatmap']['cells'] = [];
    for (let col = 0; col < HM_COLS; col++) {
      for (let row = 0; row < HM_ROWS; row++) {
        const idx = col * HM_ROWS + row;
        const slotTime = new Date(startMs + ((idx + 0.5) / HM_TOTAL) * spanMs);
        const label =
          range === '24h'
            ? slotTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
            : `${slotTime.getMonth() + 1}/${slotTime.getDate()} ${slotTime.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })}`;
        cells.push({
          row,
          col,
          tokens: hmTokens[idx] ?? 0,
          requests: hmReqs[idx] ?? 0,
          cost_usd: hmCost[idx] ?? 0,
          label,
        });
      }
    }

    const x_labels: string[] = [];
    for (let i = 0; i < 5; i++) {
      const t = new Date(startMs + (i / 4) * spanMs);
      x_labels.push(
        range === '24h'
          ? t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
          : `${t.getMonth() + 1}/${t.getDate()} ${t.toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            })}`,
      );
    }

    const sortedModels = Array.from(modelAgg.entries()).sort((a, b) => b[1].tokens - a[1].tokens);
    const totalCostUsd = Number((grandCostMicros / 1_000_000).toFixed(2));

    const distributions: TelemetryDashboardData['distributions'] = sortedModels.slice(0, 6).map(([model, m]) => {
      const mUsd = Number((m.costMicros / 1_000_000).toFixed(2));
      return {
        model,
        provider: m.provider,
        tokens: m.tokens,
        token_percent: grandTotalTokens > 0 ? Number(((m.tokens / grandTotalTokens) * 100).toFixed(1)) : 0,
        cost_usd: mUsd,
        cost_percent: grandCostMicros > 0 ? Number(((m.costMicros / grandCostMicros) * 100).toFixed(1)) : 0,
      };
    });

    const model_health: TelemetryDashboardData['model_health'] = sortedModels.slice(0, 6).map(([model, m]) => ({
      model,
      provider: m.provider,
      requests: m.requests,
      success_rate: 100,
      slots: m.slots,
    }));

    // Build reset summary banner matching Image 2
    const resetParts: string[] = [];
    for (const c of companies) {
      if (c.reset_at) {
        const d = new Date(c.reset_at);
        const tag = c.id === 'openai' ? 'GPT' : c.id === 'google' ? 'Gemini' : 'Claude';
        resetParts.push(
          `${tag} ${d.getMonth() + 1}/${d.getDate()} ${d.toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          })} 重置`,
        );
      }
    }
    const fmtStart = new Date(startMs);
    const startStr = `${fmtStart.getFullYear()}/${String(fmtStart.getMonth() + 1).padStart(2, '0')}/${String(
      fmtStart.getDate(),
    ).padStart(2, '0')} ${fmtStart.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}`;
    const resetBanner =
      resetParts.length > 0 ? `${startStr} - 现在 (${resetParts.join(' / ')})` : `${startStr} - 现在`;

    return {
      generated_at: new Date(nowMs).toISOString(),
      range,
      provider_filter: providerFilter,
      window_start: new Date(startMs).toISOString(),
      window_end: new Date(nowMs).toISOString(),
      reset_banner: resetBanner,
      companies,
      requests_card: {
        total: filteredFacts.length,
        succeeded: filteredFacts.length,
        failed: failedCount,
        series: reqSeries,
      },
      tokens_card: {
        total: grandTotalTokens,
        input_display: grandInputDisplay,
        output_display: grandOutputDisplay,
        cache_display: grandCacheDisplay,
        cache_hit_percent:
          grandInputDisplay > 0 ? Number(((grandCacheDisplay / grandInputDisplay) * 100).toFixed(1)) : 0,
        series: tokSeries,
      },
      cost_card: {
        total_usd: totalCostUsd,
        avg_per_request_usd:
          filteredFacts.length > 0 ? Number((totalCostUsd / filteredFacts.length).toFixed(2)) : 0,
        confirmed_actual_usd: confirmedUsd,
        series: costSeries,
      },
      heatmap: {
        rows: HM_ROWS,
        cols: HM_COLS,
        cells,
        x_labels,
      },
      model_health,
      distributions,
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
          workspace_id: string | null;
          context_manifest_id: string | null;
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
      workspace_id: row.workspace_id ?? null,
      context_manifest_id: row.context_manifest_id ?? null,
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
    workspaceId?: string | null;
    contextManifestId?: string | null;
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
            workspace_id, context_manifest_id, operation_digest, created_at, updated_at
          ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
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
          input.workspaceId ?? null,
          input.contextManifestId ?? null,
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
    const task = this.getTask(taskId);
    const sections: string[] = [];

    if (task && (task.context_manifest_id || task.workspace_id)) {
      const manifest = task.context_manifest_id
        ? this.getContextManifest(task.context_manifest_id)
        : task.workspace_id
          ? this.getLatestContextManifest(task.workspace_id)
          : null;
      if (manifest) {
        const isAuthorized =
          manifest.authorized_agents.includes('*') || manifest.authorized_agents.includes(task.agent_id);
        if (isAuthorized) {
          sections.push(
            `### Authorized Workspace Context Manifest (v${manifest.version}, sha256:${manifest.sha256.slice(0, 12)})\n${manifest.bundle_content}`,
          );
        }
      }
    }

    const depIds = this.getTaskDependencies(taskId);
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

  // ===== V0.4 Model Center & Prompt Center =====

  public listModelsCatalog(): ModelCatalogRecord[] {
    // Auto-discover any new models seen in local usage_facts so Model Center never lags behind local accounts!
    const distinctUsed = this.db
      .prepare('SELECT DISTINCT provider, model FROM usage_facts')
      .all() as Array<{ provider: string; model: string }>;

    const now = new Date().toISOString();
    for (const u of distinctUsed) {
      const normId = normalizeModelFamily(u.model);
      if (!normId || normId.includes('unknown')) continue;
      const exists = this.db
        .prepare('SELECT id FROM models_catalog WHERE provider = ? AND lower(model_id) = lower(?) LIMIT 1')
        .get(u.provider, normId);
      if (!exists) {
        const price = this.findPrice(u.provider, normId);
        const prettyName = normId
          .split('-')
          .map((w) => (w.toLowerCase() === 'gpt' ? 'GPT' : w.charAt(0).toUpperCase() + w.slice(1)))
          .join(' ');
        this.db
          .prepare(
            `INSERT OR IGNORE INTO models_catalog (
              id, provider, model_id, display_name, category, context_window, max_output_tokens,
              supports_vision, supports_tools, supports_reasoning, input_per_1m, output_per_1m,
              cache_read_per_1m, currency, recommended_scenarios_json, is_custom, notes, updated_at
            ) VALUES (?, ?, ?, ?, 'coding', 200000, 64000, 1, 1, 1, ?, ?, ?, 'USD', '["coding","reasoning"]', 0, '从本机账号使用记录自动发现并同步', ?)`,
          )
          .run(
            `mdl_auto_${crypto.randomBytes(4).toString('hex')}`,
            u.provider,
            normId,
            prettyName,
            price?.input_per_1m ?? 2.0,
            price?.output_per_1m ?? 8.0,
            price?.cache_read_per_1m ?? 0.4,
            now,
          );
      }
    }

    const connectedProviders = new Set(
      (
        this.db
          .prepare(`SELECT DISTINCT provider FROM connections WHERE status = 'connected'`)
          .all() as Array<{ provider: string }>
      ).map((r) => r.provider),
    );

    const usageStats = this.db
      .prepare(
        `SELECT provider, model, token_semantics_json, input_tokens, output_tokens, cache_tokens
         FROM usage_facts`,
      )
      .all() as Array<{
      provider: string;
      model: string;
      token_semantics_json: string;
      input_tokens: number | null;
      output_tokens: number | null;
      cache_tokens: number | null;
    }>;

    return this.modelDefinitions().map((r) => {
      const matchedUsage = usageStats.filter(
        (u) =>
          u.provider === r.provider &&
          normalizeModelFamily(u.model).toLowerCase() === r.model_id.toLowerCase(),
      );
      const reqs = matchedUsage.length;
      const toks = matchedUsage.reduce((acc, u) => {
        const sem = JSON.parse(u.token_semantics_json) as TokenSemantics;
        return acc + computeEffectiveTotalTokens(u.input_tokens, u.output_tokens, u.cache_tokens, sem);
      }, 0);

      return {
        ...r,
        historical_requests: reqs,
        historical_tokens: toks,
        provider_connected: connectedProviders.has(r.provider),
      };
    });
  }

  private modelDefinitions() {
    const rows = this.db
      .prepare('SELECT * FROM models_catalog ORDER BY provider ASC, input_per_1m DESC')
      .all() as Array<{
      id: string;
      provider: string;
      model_id: string;
      display_name: string;
      category: ModelCategory;
      context_window: number;
      max_output_tokens: number;
      supports_vision: number;
      supports_tools: number;
      supports_reasoning: number;
      input_per_1m: number;
      output_per_1m: number;
      cache_read_per_1m: number | null;
      currency: string;
      recommended_scenarios_json: string;
      is_custom: number;
      notes: string | null;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      provider: r.provider,
      model_id: r.model_id,
      display_name: r.display_name,
      category: r.category,
      context_window: r.context_window,
      max_output_tokens: r.max_output_tokens,
      supports_vision: Boolean(r.supports_vision),
      supports_tools: Boolean(r.supports_tools),
      supports_reasoning: Boolean(r.supports_reasoning),
      input_per_1m: r.input_per_1m,
      output_per_1m: r.output_per_1m,
      cache_read_per_1m: r.cache_read_per_1m,
      currency: r.currency,
      recommended_scenarios: JSON.parse(r.recommended_scenarios_json) as ModelTaskScenario[],
      is_custom: Boolean(r.is_custom),
      notes: r.notes,
      updated_at: r.updated_at,
    }));
  }

  public upsertModelCatalog(input: UpsertModelInput): { model: ModelCatalogRecord; event: EventEnvelope } {
    return this.inTransaction(() => {
      const event = this.writeModel(input);
      const model = this.listModelsCatalog().find((m) => m.id === event.subject.id)!;
      return { model, event };
    });
  }

  private writeModel(input: UpsertModelInput): EventEnvelope {
    const now = new Date().toISOString();
    const existing = input.id
      ? (this.db.prepare('SELECT id, is_custom FROM models_catalog WHERE id = ?').get(input.id) as
          | { id: string; is_custom: number }
          | undefined)
      : (this.db
          .prepare('SELECT id, is_custom FROM models_catalog WHERE provider = ? AND model_id = ?')
          .get(input.provider, input.model_id) as { id: string; is_custom: number } | undefined);

    const id = existing?.id ?? input.id ?? `mdl_${crypto.randomBytes(5).toString('hex')}`;

    if (existing) {
      this.db
        .prepare(
          `UPDATE models_catalog
           SET provider = ?, model_id = ?, display_name = ?, category = ?,
               context_window = ?, max_output_tokens = ?, supports_vision = ?,
               supports_tools = ?, supports_reasoning = ?, input_per_1m = ?,
               output_per_1m = ?, cache_read_per_1m = ?, currency = ?,
               recommended_scenarios_json = ?, notes = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          input.provider,
          input.model_id,
          input.display_name,
          input.category,
          input.context_window,
          input.max_output_tokens,
          input.supports_vision ? 1 : 0,
          input.supports_tools ? 1 : 0,
          input.supports_reasoning ? 1 : 0,
          input.input_per_1m,
          input.output_per_1m,
          input.cache_read_per_1m ?? null,
          input.currency,
          JSON.stringify(input.recommended_scenarios),
          input.notes ?? null,
          now,
          id,
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO models_catalog (
            id, provider, model_id, display_name, category, context_window, max_output_tokens,
            supports_vision, supports_tools, supports_reasoning, input_per_1m, output_per_1m,
            cache_read_per_1m, currency, recommended_scenarios_json, is_custom, notes, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        )
        .run(
          id,
          input.provider,
          input.model_id,
          input.display_name,
          input.category,
          input.context_window,
          input.max_output_tokens,
          input.supports_vision ? 1 : 0,
          input.supports_tools ? 1 : 0,
          input.supports_reasoning ? 1 : 0,
          input.input_per_1m,
          input.output_per_1m,
          input.cache_read_per_1m ?? null,
          input.currency,
          JSON.stringify(input.recommended_scenarios),
          input.notes ?? null,
          now,
        );
    }

    // Sync price_versions so Usage cost estimates immediately reflect updated model prices
    this.db
      .prepare(
        `INSERT INTO price_versions (
          id, provider, model, currency, input_per_1m, output_per_1m, cache_read_per_1m, effective_from, source_label
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Model Center Updated Price')`,
      )
      .run(
        `prc_${crypto.randomBytes(5).toString('hex')}`,
        input.provider,
        input.model_id,
        input.currency,
        input.input_per_1m,
        input.output_per_1m,
        input.cache_read_per_1m ?? null,
        now,
      );

    return this.appendEvent({
      type: 'model.updated',
      subject: { type: 'model', id },
      payload: { provider: input.provider, model_id: input.model_id },
    });
  }

  public deleteCustomModel(id: string): boolean {
    const res = this.db.prepare('DELETE FROM models_catalog WHERE id = ? AND is_custom = 1').run(id);
    return Number(res.changes) > 0;
  }

  public getTaskModelBindings(): Record<string, string> {
    const rows = this.db
      .prepare('SELECT scenario, model_catalog_id FROM task_model_bindings')
      .all() as Array<{ scenario: string; model_catalog_id: string }>;
    const out: Record<string, string> = {};
    for (const r of rows) out[r.scenario] = r.model_catalog_id;
    return out;
  }

  public setTaskModelBinding(scenario: ModelTaskScenario, modelCatalogId: string): Record<string, string> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO task_model_bindings (scenario, model_catalog_id, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(scenario) DO UPDATE SET model_catalog_id = excluded.model_catalog_id, updated_at = excluded.updated_at`,
      )
      .run(scenario, modelCatalogId, now);
    return this.getTaskModelBindings();
  }

  public recommendModelsForScenario(
    scenario: ModelTaskScenario,
    maxInputPer1m?: number,
  ): Array<{ model: ModelCatalogRecord; reason: string }> {
    let candidates = this.listModelsCatalog().filter((m) => m.recommended_scenarios.includes(scenario));
    if (maxInputPer1m !== undefined && Number.isFinite(maxInputPer1m)) {
      candidates = candidates.filter((m) => m.input_per_1m <= maxInputPer1m);
    }

    return candidates
      .sort((a, b) => {
        if (a.provider_connected !== b.provider_connected) return a.provider_connected ? -1 : 1;
        return a.input_per_1m - b.input_per_1m;
      })
      .map((m) => ({
        model: m,
        reason: `${m.provider_connected ? '当前平台已连接 · ' : ''}上下文 ${(m.context_window / 1000).toFixed(0)}K · 单价 $${m.input_per_1m}/$${m.output_per_1m} per 1M（仅作透明建议，不自动切号扣费）`,
      }));
  }

  // ===== Prompts Repository =====

  public getPrompt(id: string): PromptRecord | null {
    const row = this.db.prepare('SELECT * FROM prompts WHERE id = ?').get(id) as
      | {
          id: string;
          title: string;
          category: PromptCategory;
          tags_json: string;
          shortcut: string | null;
          is_favorite: number;
          shared_with_extension: number;
          target_model_family: PromptRecord['target_model_family'];
          latest_version: number;
          usage_count: number;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) return null;

    const ver = this.db
      .prepare('SELECT content, variables_json FROM prompt_versions WHERE prompt_id = ? AND version = ?')
      .get(row.id, row.latest_version) as { content: string; variables_json: string } | undefined;

    return {
      id: row.id,
      title: row.title,
      category: row.category,
      tags: JSON.parse(row.tags_json) as string[],
      shortcut: row.shortcut,
      is_favorite: Boolean(row.is_favorite),
      shared_with_extension: Boolean(row.shared_with_extension),
      target_model_family: row.target_model_family,
      latest_version: row.latest_version,
      content: ver?.content ?? '',
      variables: ver ? (JSON.parse(ver.variables_json) as string[]) : [],
      usage_count: row.usage_count,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  public listPrompts(opts?: { sharedOnly?: boolean; category?: string; query?: string }): PromptRecord[] {
    const rows = this.db
      .prepare('SELECT id FROM prompts ORDER BY is_favorite DESC, updated_at DESC')
      .all() as Array<{ id: string }>;

    let items = rows.map((r) => this.getPrompt(r.id)!);
    if (opts?.sharedOnly) {
      items = items.filter((p) => p.shared_with_extension);
    }
    if (opts?.category && opts.category !== 'all') {
      items = items.filter((p) => p.category === opts.category);
    }
    if (opts?.query && opts.query.trim()) {
      const q = opts.query.trim().toLowerCase();
      items = items.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.content.toLowerCase().includes(q) ||
          (p.shortcut ?? '').toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q)),
      );
    }
    return items;
  }

  public listPromptVersions(promptId: string): PromptVersionRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM prompt_versions WHERE prompt_id = ? ORDER BY version DESC')
      .all(promptId) as Array<{
      id: string;
      prompt_id: string;
      version: number;
      content: string;
      variables_json: string;
      change_note: string | null;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      prompt_id: r.prompt_id,
      version: r.version,
      content: r.content,
      variables: JSON.parse(r.variables_json) as string[],
      change_note: r.change_note,
      created_at: r.created_at,
    }));
  }

  public createPrompt(input: CreatePromptInput, restoredId?: string): { prompt: PromptRecord; event: EventEnvelope } {
    return this.inTransaction(() => {
      const id = restoredId ?? `prm_${crypto.randomBytes(5).toString('hex')}`;
      const now = new Date().toISOString();
      const vars = extractPromptVariables(input.content);

      this.db
        .prepare(
          `INSERT INTO prompts (
            id, title, category, tags_json, shortcut, is_favorite,
            shared_with_extension, target_model_family, latest_version, usage_count, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
        )
        .run(
          id,
          input.title,
          input.category,
          JSON.stringify(input.tags),
          input.shortcut ?? null,
          input.is_favorite ? 1 : 0,
          input.shared_with_extension ? 1 : 0,
          input.target_model_family,
          now,
          now,
        );

      this.db
        .prepare(
          `INSERT INTO prompt_versions (id, prompt_id, version, content, variables_json, change_note, created_at)
           VALUES (?, ?, 1, ?, ?, ?, ?)`,
        )
        .run(
          `prv_${crypto.randomBytes(5).toString('hex')}`,
          id,
          input.content,
          JSON.stringify(vars),
          input.change_note ?? '创建模板',
          now,
        );

      const event = this.appendEvent({
        type: 'prompt.updated',
        subject: { type: 'prompt', id },
        payload: { title: input.title, version: 1 },
      });

      return { prompt: this.getPrompt(id)!, event };
    });
  }

  public updatePrompt(id: string, patch: UpdatePromptInput): { prompt: PromptRecord; event: EventEnvelope } | null {
    return this.inTransaction(() => {
      const current = this.getPrompt(id);
      if (!current) return null;

      const now = new Date().toISOString();
      const contentChanged = patch.content !== undefined && patch.content !== current.content;
      const nextVersion = contentChanged ? current.latest_version + 1 : current.latest_version;

      if (contentChanged) {
        const vars = extractPromptVariables(patch.content!);
        this.db
          .prepare(
            `INSERT INTO prompt_versions (id, prompt_id, version, content, variables_json, change_note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            `prv_${crypto.randomBytes(5).toString('hex')}`,
            id,
            nextVersion,
            patch.content!,
            JSON.stringify(vars),
            patch.change_note ?? `修订 v${nextVersion}`,
            now,
          );
      }

      this.db
        .prepare(
          `UPDATE prompts
           SET title = ?, category = ?, tags_json = ?, shortcut = ?,
               is_favorite = ?, shared_with_extension = ?, target_model_family = ?,
               latest_version = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          patch.title ?? current.title,
          patch.category ?? current.category,
          JSON.stringify(patch.tags ?? current.tags),
          patch.shortcut !== undefined ? patch.shortcut : current.shortcut,
          (patch.is_favorite ?? current.is_favorite) ? 1 : 0,
          (patch.shared_with_extension ?? current.shared_with_extension) ? 1 : 0,
          patch.target_model_family ?? current.target_model_family,
          nextVersion,
          now,
          id,
        );

      const event = this.appendEvent({
        type: 'prompt.updated',
        subject: { type: 'prompt', id },
        payload: { title: patch.title ?? current.title, version: nextVersion },
      });

      return { prompt: this.getPrompt(id)!, event };
    });
  }

  public recordPromptUse(id: string): void {
    this.db.prepare('UPDATE prompts SET usage_count = usage_count + 1 WHERE id = ?').run(id);
  }

  public deletePrompt(id: string): boolean {
    return this.inTransaction(() => {
      this.db.prepare('DELETE FROM prompt_versions WHERE prompt_id = ?').run(id);
      const res = this.db.prepare('DELETE FROM prompts WHERE id = ?').run(id);
      return Number(res.changes) > 0;
    });
  }

  // ===== V0.5 Project Workspaces & Multi-Agent Context Manifests =====

  private validateSafeWorkspacePath(rawPath: string): string {
    const resolved = path.resolve(rawPath.trim());
    const parsed = path.parse(resolved);
    if (parsed.root.toLowerCase() === resolved.toLowerCase()) {
      const err = new Error('WORKSPACE_ROOT_DRIVE_FORBIDDEN: 禁止将磁盘根目录直接设为项目工作空间');
      (err as Error & { code?: string }).code = 'VALIDATION_ERROR';
      throw err;
    }
    const lower = resolved.toLowerCase();
    if (lower.startsWith('c:\\windows') || lower === 'c:\\program files' || lower === 'c:\\program files (x86)') {
      const err = new Error('WORKSPACE_SYSTEM_DIR_FORBIDDEN: 禁止关联操作系统目录');
      (err as Error & { code?: string }).code = 'VALIDATION_ERROR';
      throw err;
    }
    if (!fs.existsSync(resolved)) {
      const err = new Error(`WORKSPACE_PATH_NOT_FOUND: 目录不存在 (${resolved})`);
      (err as Error & { code?: string }).code = 'VALIDATION_ERROR';
      throw err;
    }
    const st = fs.statSync(resolved);
    if (!st.isDirectory()) {
      const err = new Error('WORKSPACE_PATH_NOT_DIRECTORY: 路径必须是文件夹');
      (err as Error & { code?: string }).code = 'VALIDATION_ERROR';
      throw err;
    }
    return resolved;
  }

  private isSensitiveEntryName(name: string): boolean {
    const lower = name.toLowerCase();
    if (lower === '.env' || lower.startsWith('.env.')) return true;
    if (lower.includes('secret') || lower.includes('credential') || lower.includes('private_key')) return true;
    if (lower.endsWith('.pem') || lower.endsWith('.key') || lower.endsWith('.pfx') || lower.startsWith('id_rsa')) {
      return true;
    }
    return false;
  }

  private parseTasksMarkdownProgress(content: string | null): {
    completed_items: number;
    pending_items: number;
    percent: number;
  } {
    if (!content) return { completed_items: 0, pending_items: 0, percent: 0 };
    const doneMatches = content.match(/^\s*[-*]\s+\[[xX]\]/gm);
    const todoMatches = content.match(/^\s*[-*]\s+\[\s\]/gm);
    const completed = doneMatches ? doneMatches.length : 0;
    const pending = todoMatches ? todoMatches.length : 0;
    const total = completed + pending;
    const percent = total > 0 ? Number(((completed / total) * 100).toFixed(1)) : 0;
    return { completed_items: completed, pending_items: pending, percent };
  }

  private inspectWorkspaceDirectory(rootPath: string): {
    techStack: string[];
    gitBranch: string | null;
    topFiles: WorkspaceFileEntry[];
  } {
    const tech = new Set<string>();
    let gitBranch: string | null = null;
    const topFiles: WorkspaceFileEntry[] = [];

    try {
      const gitHeadPath = path.join(rootPath, '.git', 'HEAD');
      if (fs.existsSync(gitHeadPath)) {
        const headRaw = fs.readFileSync(gitHeadPath, 'utf8').trim();
        if (headRaw.startsWith('ref: refs/heads/')) {
          gitBranch = headRaw.replace('ref: refs/heads/', '').trim();
        } else if (headRaw.length >= 7) {
          gitBranch = headRaw.slice(0, 8);
        }
      }
    } catch {
      // Ignore git head read errors
    }

    const pkgPath = path.join(rootPath, 'package.json');
    if (fs.existsSync(pkgPath)) {
      tech.add('Node.js');
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
        if (allDeps.typescript || fs.existsSync(path.join(rootPath, 'tsconfig.json')) || fs.existsSync(path.join(rootPath, 'tsconfig.base.json'))) {
          tech.add('TypeScript');
        }
        if (allDeps.react) tech.add('React');
        if (allDeps.electron) tech.add('Electron');
        if (allDeps.tailwindcss) tech.add('Tailwind CSS');
        if (allDeps.next) tech.add('Next.js');
        if (allDeps.vue) tech.add('Vue');
        if (allDeps.vitest) tech.add('Vitest');
      } catch {
        // Ignore malformed package.json
      }
    }
    if (fs.existsSync(path.join(rootPath, 'tsconfig.json')) || fs.existsSync(path.join(rootPath, 'tsconfig.base.json'))) {
      tech.add('TypeScript');
    }
    if (fs.existsSync(path.join(rootPath, 'pyproject.toml')) || fs.existsSync(path.join(rootPath, 'requirements.txt'))) {
      tech.add('Python');
    }
    if (fs.existsSync(path.join(rootPath, 'Cargo.toml'))) tech.add('Rust');
    if (fs.existsSync(path.join(rootPath, 'go.mod'))) tech.add('Go');

    try {
      const entries = fs.readdirSync(rootPath, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist' || this.isSensitiveEntryName(entry.name)) {
          continue;
        }
        let sizeBytes: number | null = null;
        if (entry.isFile()) {
          try {
            sizeBytes = fs.statSync(path.join(rootPath, entry.name)).size;
          } catch {
            sizeBytes = null;
          }
        }
        topFiles.push({
          name: entry.name,
          kind: entry.isDirectory() ? 'directory' : 'file',
          size_bytes: sizeBytes,
        });
      }
      topFiles.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    } catch {
      // Ignore directory listing errors
    }

    return {
      techStack: Array.from(tech),
      gitBranch,
      topFiles: topFiles.slice(0, 40),
    };
  }

  private scaffoldMissingDocsExclusive(rootPath: string, projectName: string): string[] {
    const templates: Record<string, string> = {
      'PROJECT.md': `# ${projectName}\n\n## 项目目标\n- 在此记录项目的核心定位、目标用户与关键交付范围。\n`,
      'ARCHITECTURE.md': `# ${projectName} 系统架构\n\n## 模块边界与数据流\n- 在此记录核心模块划分、通信协议与安全约束。\n`,
      'TASKS.md': `# ${projectName} 任务清单\n\n- [x] 初始化工作空间上下文\n- [ ] 完成核心模块设计与测试\n`,
      'CHANGELOG.md': `# Changelog\n\n## [Unreleased]\n- 初始化项目文档结构。\n`,
      'DECISIONS.md': `# 技术决策记录 (ADR)\n\n## ADR-001: 初始技术选型\n- **状态**：已采纳\n- **背景与决策**：记录关键架构权衡。\n`,
    };

    const created: string[] = [];
    for (const [docName, content] of Object.entries(templates)) {
      const fullPath = path.join(rootPath, docName);
      if (fs.existsSync(fullPath)) continue;
      try {
        // 'wx' atomic flag guarantees existing user files can NEVER be overwritten!
        fs.writeFileSync(fullPath, content, { encoding: 'utf8', flag: 'wx' });
        created.push(docName);
      } catch {
        // EEXIST or read-only directory -> safely skip without overwriting
      }
    }
    return created;
  }

  public getWorkspace(id: string): WorkspaceRecord | null {
    const row = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(id) as
      | {
          id: string;
          name: string;
          root_path: string;
          description: string | null;
          tech_stack_json: string;
          git_branch: string | null;
          completed_items: number;
          pending_items: number;
          progress_percent: number;
          latest_manifest_version: number;
          last_indexed_at: string | null;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) return null;

    const docCountRow = this.db
      .prepare('SELECT COUNT(*) as c FROM workspace_documents WHERE workspace_id = ? AND exists_on_disk = 1')
      .get(id) as { c: number };

    return {
      id: row.id,
      name: row.name,
      root_path: row.root_path,
      description: row.description,
      tech_stack: JSON.parse(row.tech_stack_json) as string[],
      git_branch: row.git_branch,
      progress: {
        completed_items: row.completed_items,
        pending_items: row.pending_items,
        percent: row.progress_percent,
      },
      doc_count: docCountRow?.c ?? 0,
      latest_manifest_version: row.latest_manifest_version,
      last_indexed_at: row.last_indexed_at,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  public listWorkspaces(): WorkspaceRecord[] {
    const rows = this.db
      .prepare('SELECT id FROM workspaces ORDER BY updated_at DESC')
      .all() as Array<{ id: string }>;
    return rows.map((r) => this.getWorkspace(r.id)!);
  }

  public listWorkspaceDocuments(workspaceId: string): WorkspaceDocRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM workspace_documents WHERE workspace_id = ? ORDER BY doc_name ASC')
      .all(workspaceId) as Array<{
      id: string;
      workspace_id: string;
      doc_name: string;
      relative_path: string;
      exists_on_disk: number;
      size_bytes: number;
      sha256: string | null;
      content: string | null;
      last_modified_at: string | null;
      indexed_at: string;
    }>;

    // Sort following STANDARD_WORKSPACE_DOCS order first
    const orderMap = new Map<string, number>(STANDARD_WORKSPACE_DOCS.map((d, i) => [d, i]));
    return rows
      .map((r) => ({
        id: r.id,
        workspace_id: r.workspace_id,
        doc_name: r.doc_name,
        relative_path: r.relative_path,
        exists_on_disk: Boolean(r.exists_on_disk),
        size_bytes: r.size_bytes,
        sha256: r.sha256,
        content: r.content,
        last_modified_at: r.last_modified_at,
        indexed_at: r.indexed_at,
      }))
      .sort((a, b) => (orderMap.get(a.doc_name) ?? 99) - (orderMap.get(b.doc_name) ?? 99));
  }

  public createWorkspace(
    input: CreateWorkspaceInput,
    actorClientId: string,
    requestId: string,
  ): { workspace: WorkspaceRecord; scaffolded_docs: string[]; event: EventEnvelope } {
    const safeRoot = this.validateSafeWorkspacePath(input.root_path);
    const existing = this.db
      .prepare('SELECT id FROM workspaces WHERE lower(root_path) = lower(?)')
      .get(safeRoot) as { id: string } | undefined;
    if (existing) {
      const reindexed = this.indexWorkspace(existing.id);
      return { workspace: reindexed.workspace, scaffolded_docs: [], event: reindexed.event };
    }

    const scaffoldedDocs = input.scaffold_missing_docs
      ? this.scaffoldMissingDocsExclusive(safeRoot, input.name.trim())
      : [];

    const id = `wks_${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date().toISOString();

    this.inTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO workspaces (
            id, name, root_path, description, tech_stack_json, git_branch,
            completed_items, pending_items, progress_percent, latest_manifest_version,
            last_indexed_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, '[]', NULL, 0, 0, 0, 0, NULL, ?, ?)`,
        )
        .run(id, input.name.trim(), safeRoot, input.description?.trim() || null, now, now);

      this.recordAudit({
        actorClientId,
        action: 'workspace.create',
        targetType: 'workspace',
        targetId: id,
        decision: 'allow',
        requestId,
        details: { root_path: safeRoot, scaffolded_docs: scaffoldedDocs },
      });
    });

    const indexed = this.indexWorkspace(id);
    return { workspace: indexed.workspace, scaffolded_docs: scaffoldedDocs, event: indexed.event };
  }

  public indexWorkspace(workspaceId: string): {
    workspace: WorkspaceRecord;
    documents: WorkspaceDocRecord[];
    event: EventEnvelope;
  } {
    const current = this.getWorkspace(workspaceId);
    if (!current) {
      const err = new Error('WORKSPACE_NOT_FOUND');
      (err as Error & { code?: string }).code = 'NOT_FOUND';
      throw err;
    }

    const safeRoot = this.validateSafeWorkspacePath(current.root_path);
    const dirInfo = this.inspectWorkspaceDirectory(safeRoot);
    const now = new Date().toISOString();
    let tasksContent: string | null = null;

    return this.inTransaction(() => {
      for (const docName of STANDARD_WORKSPACE_DOCS) {
        const fullPath = path.join(safeRoot, docName);
        let existsOnDisk = false;
        let sizeBytes = 0;
        let sha256: string | null = null;
        let content: string | null = null;
        let mtimeIso: string | null = null;

        if (fs.existsSync(fullPath)) {
          try {
            const st = fs.statSync(fullPath);
            if (st.isFile()) {
              existsOnDisk = true;
              sizeBytes = st.size;
              mtimeIso = st.mtime.toISOString();
              const rawBuf = fs.readFileSync(fullPath);
              sha256 = crypto.createHash('sha256').update(rawBuf).digest('hex');
              // Cap stored preview at 64KB UTF-8 to keep SQLite nimble
              content = rawBuf.subarray(0, 65536).toString('utf8');
              if (docName === 'TASKS.md') {
                tasksContent = content;
              }
            }
          } catch {
            existsOnDisk = false;
          }
        }

        const existingDoc = this.db
          .prepare('SELECT id FROM workspace_documents WHERE workspace_id = ? AND doc_name = ?')
          .get(workspaceId, docName) as { id: string } | undefined;

        if (existingDoc) {
          this.db
            .prepare(
              `UPDATE workspace_documents
               SET exists_on_disk = ?, size_bytes = ?, sha256 = ?, content = ?, last_modified_at = ?, indexed_at = ?
               WHERE id = ?`,
            )
            .run(existsOnDisk ? 1 : 0, sizeBytes, sha256, content, mtimeIso, now, existingDoc.id);
        } else {
          this.db
            .prepare(
              `INSERT INTO workspace_documents (
                id, workspace_id, doc_name, relative_path, exists_on_disk,
                size_bytes, sha256, content, last_modified_at, indexed_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              `wdoc_${crypto.randomBytes(5).toString('hex')}`,
              workspaceId,
              docName,
              docName,
              existsOnDisk ? 1 : 0,
              sizeBytes,
              sha256,
              content,
              mtimeIso,
              now,
            );
        }
      }

      const progress = this.parseTasksMarkdownProgress(tasksContent);
      this.db
        .prepare(
          `UPDATE workspaces
           SET tech_stack_json = ?, git_branch = ?, completed_items = ?,
               pending_items = ?, progress_percent = ?, last_indexed_at = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          JSON.stringify(dirInfo.techStack),
          dirInfo.gitBranch,
          progress.completed_items,
          progress.pending_items,
          progress.percent,
          now,
          now,
          workspaceId,
        );

      const workspace = this.getWorkspace(workspaceId)!;
      const documents = this.listWorkspaceDocuments(workspaceId);
      const event = this.appendEvent({
        type: 'workspace.changed',
        subject: { type: 'workspace', id: workspaceId },
        payload: {
          name: workspace.name,
          doc_count: workspace.doc_count,
          progress_percent: workspace.progress.percent,
        },
      });
      return { workspace, documents, event };
    });
  }

  public scaffoldWorkspaceDocs(
    workspaceId: string,
    actorClientId: string,
    requestId: string,
  ): { created_files: string[]; workspace: WorkspaceRecord; documents: WorkspaceDocRecord[]; event: EventEnvelope } {
    const ws = this.getWorkspace(workspaceId);
    if (!ws) {
      const err = new Error('WORKSPACE_NOT_FOUND');
      (err as Error & { code?: string }).code = 'NOT_FOUND';
      throw err;
    }
    const createdFiles = this.scaffoldMissingDocsExclusive(ws.root_path, ws.name);
    this.recordAudit({
      actorClientId,
      action: 'workspace.scaffold_missing_docs',
      targetType: 'workspace',
      targetId: workspaceId,
      decision: 'allow',
      requestId,
      details: { created_files: createdFiles, overwrite_policy: 'never_overwrite_wx' },
    });
    const indexed = this.indexWorkspace(workspaceId);
    return { created_files: createdFiles, ...indexed };
  }

  public getWorkspaceDetail(workspaceId: string): {
    workspace: WorkspaceRecord;
    documents: WorkspaceDocRecord[];
    manifests: ContextManifestRecord[];
    top_files: WorkspaceFileEntry[];
    tasks: TaskRecord[];
  } | null {
    const workspace = this.getWorkspace(workspaceId);
    if (!workspace) return null;
    const documents = this.listWorkspaceDocuments(workspaceId);
    const manifests = this.listContextManifests(workspaceId);
    const dirInfo = fs.existsSync(workspace.root_path)
      ? this.inspectWorkspaceDirectory(workspace.root_path)
      : { topFiles: [] };
    const normRoot = path.normalize(workspace.root_path).toLowerCase();
    const tasks = this.listTasks().filter(
      (t) =>
        t.workspace_id === workspaceId ||
        path.normalize(t.working_dir).toLowerCase() === normRoot ||
        path.normalize(t.working_dir).toLowerCase().startsWith(normRoot + path.sep),
    );
    return {
      workspace,
      documents,
      manifests,
      top_files: dirInfo.topFiles,
      tasks,
    };
  }

  /**
   * A12: Removing a workspace ONLY unlinks it from Nexus AI's SQLite database.
   * It MUST NEVER delete or modify any files inside the user's project directory!
   */
  public removeWorkspace(
    workspaceId: string,
    actorClientId: string,
    requestId: string,
  ): { removed: boolean; root_path: string; event: EventEnvelope } | null {
    return this.inTransaction(() => {
      const ws = this.getWorkspace(workspaceId);
      if (!ws) return null;

      this.db
        .prepare('UPDATE tasks SET workspace_id = NULL, context_manifest_id = NULL WHERE workspace_id = ?')
        .run(workspaceId);
      this.db.prepare('DELETE FROM context_manifests WHERE workspace_id = ?').run(workspaceId);
      this.db.prepare('DELETE FROM workspace_documents WHERE workspace_id = ?').run(workspaceId);
      this.db.prepare('DELETE FROM workspaces WHERE id = ?').run(workspaceId);

      this.recordAudit({
        actorClientId,
        action: 'workspace.unlink_only',
        targetType: 'workspace',
        targetId: workspaceId,
        decision: 'allow',
        requestId,
        details: { root_path: ws.root_path, disk_files_touched: false },
      });

      const event = this.appendEvent({
        type: 'workspace.changed',
        subject: { type: 'workspace', id: workspaceId },
        correlation_id: requestId,
        payload: { action: 'unlinked', name: ws.name },
      });

      return { removed: true, root_path: ws.root_path, event };
    });
  }

  public createContextManifest(
    workspaceId: string,
    input: CreateContextManifestInput,
  ): { manifest: ContextManifestRecord; event: EventEnvelope } {
    return this.inTransaction(() => {
      const ws = this.getWorkspace(workspaceId);
      if (!ws) {
        const err = new Error('WORKSPACE_NOT_FOUND');
        (err as Error & { code?: string }).code = 'NOT_FOUND';
        throw err;
      }

      const docs = this.listWorkspaceDocuments(workspaceId).filter(
        (d) => d.exists_on_disk && d.content && input.included_docs.includes(d.doc_name),
      );
      if (docs.length === 0) {
        const err = new Error('NO_EXISTING_DOCS_SELECTED: 所选项目文档均不存在或为空');
        (err as Error & { code?: string }).code = 'VALIDATION_ERROR';
        throw err;
      }

      const nextVersion = ws.latest_manifest_version + 1;
      const now = new Date().toISOString();

      const headerLines = [
        `# Nexus AI Project Context Manifest — ${ws.name} (v${nextVersion})`,
        `- Workspace Root: \`${ws.root_path}\``,
        `- Tech Stack: ${ws.tech_stack.length > 0 ? ws.tech_stack.join(', ') : 'General'}`,
        ...(ws.git_branch ? [`- Git Branch: \`${ws.git_branch}\``] : []),
        `- Task Progress: ${ws.progress.completed_items}/${ws.progress.completed_items + ws.progress.pending_items} (${ws.progress.percent}%)`,
        `- Generated At: ${now}`,
      ];
      if (input.custom_instruction && input.custom_instruction.trim()) {
        headerLines.push(`\n## Shared Collaboration Instruction\n${input.custom_instruction.trim()}`);
      }

      const docSections = docs.map(
        (d) =>
          `## Document: ${d.doc_name} (sha256:${(d.sha256 ?? '').slice(0, 12)})\n\n${(d.content ?? '').trim()}`,
      );

      const bundleContent = `${headerLines.join('\n')}\n\n---\n\n${docSections.join('\n\n---\n\n')}`;
      const sha256 = crypto.createHash('sha256').update(bundleContent, 'utf8').digest('hex');
      const tokenEstimate = Math.max(1, Math.ceil(Buffer.byteLength(bundleContent, 'utf8') / 3.6));
      const id = `cmf_${crypto.randomBytes(5).toString('hex')}`;
      const includedNames = docs.map((d) => d.doc_name);
      const authorizedAgents = input.authorized_agents.length > 0 ? input.authorized_agents : ['*'];

      this.db
        .prepare(
          `INSERT INTO context_manifests (
            id, workspace_id, version, included_docs_json, bundle_content,
            sha256, token_estimate, authorized_agents_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          workspaceId,
          nextVersion,
          JSON.stringify(includedNames),
          bundleContent,
          sha256,
          tokenEstimate,
          JSON.stringify(authorizedAgents),
          now,
        );

      this.db
        .prepare('UPDATE workspaces SET latest_manifest_version = ?, updated_at = ? WHERE id = ?')
        .run(nextVersion, now, workspaceId);

      const manifest = this.getContextManifest(id)!;
      const event = this.appendEvent({
        type: 'context_manifest.created',
        subject: { type: 'context_manifest', id },
        payload: {
          workspace_id: workspaceId,
          version: nextVersion,
          sha256: sha256.slice(0, 16),
          token_estimate: tokenEstimate,
        },
      });

      return { manifest, event };
    });
  }

  public getContextManifest(id: string): ContextManifestRecord | null {
    const row = this.db.prepare('SELECT * FROM context_manifests WHERE id = ?').get(id) as
      | {
          id: string;
          workspace_id: string;
          version: number;
          included_docs_json: string;
          bundle_content: string;
          sha256: string;
          token_estimate: number;
          authorized_agents_json: string;
          created_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      workspace_id: row.workspace_id,
      version: row.version,
      included_docs: JSON.parse(row.included_docs_json) as string[],
      bundle_content: row.bundle_content,
      sha256: row.sha256,
      token_estimate: row.token_estimate,
      authorized_agents: JSON.parse(row.authorized_agents_json) as string[],
      created_at: row.created_at,
    };
  }

  public getLatestContextManifest(workspaceId: string): ContextManifestRecord | null {
    const row = this.db
      .prepare('SELECT id FROM context_manifests WHERE workspace_id = ? ORDER BY version DESC LIMIT 1')
      .get(workspaceId) as { id: string } | undefined;
    return row ? this.getContextManifest(row.id) : null;
  }

  public listContextManifests(workspaceId: string): ContextManifestRecord[] {
    const rows = this.db
      .prepare('SELECT id FROM context_manifests WHERE workspace_id = ? ORDER BY version DESC LIMIT 20')
      .all(workspaceId) as Array<{ id: string }>;
    return rows.map((r) => this.getContextManifest(r.id)!);
  }

  // ===== V0.5 Automations & Notification Center =====

  public computeNextScheduleIso(
    triggerKind: AutomationTriggerKind,
    triggerConfig: Record<string, unknown>,
    fromDate: Date = new Date(),
  ): string | null {
    if (triggerKind === 'schedule_daily') {
      const dailyTime = typeof triggerConfig.daily_time === 'string' ? triggerConfig.daily_time : '21:00';
      const [hhRaw = '21', mmRaw = '00'] = dailyTime.split(':');
      const hh = Math.min(23, Math.max(0, Number(hhRaw) || 21));
      const mm = Math.min(59, Math.max(0, Number(mmRaw) || 0));
      const next = new Date(fromDate.getTime());
      next.setSeconds(0, 0);
      next.setHours(hh, mm, 0, 0);
      if (next.getTime() <= fromDate.getTime()) {
        next.setDate(next.getDate() + 1);
      }
      return next.toISOString();
    }
    if (triggerKind === 'schedule_interval') {
      const mins = Math.max(1, Number(triggerConfig.interval_minutes) || 60);
      return new Date(fromDate.getTime() + mins * 60 * 1000).toISOString();
    }
    return null;
  }

  private ensureDefaultAutomationRules(): void {
    const countRow = this.db.prepare('SELECT COUNT(*) as c FROM automation_rules').get() as { c: number };
    if ((countRow?.c ?? 0) > 0) return;

    const now = new Date();
    const nowIso = now.toISOString();
    const defaults: Array<{
      id: string;
      name: string;
      description: string;
      trigger_kind: AutomationTriggerKind;
      trigger_config: Record<string, unknown>;
      action_kind: AutomationActionKind;
      action_config: Record<string, unknown>;
      catch_up_policy: CatchUpPolicy;
      cooldown_minutes: number;
    }> = [
      {
        id: 'rul_daily_usage_report',
        name: '每日 AI 使用量与费用报告',
        description: '每日定时汇总 OpenAI / Gemini / Claude Token 消耗、缓存命中率、等效费用与额度状态，生成 Markdown 日报。',
        trigger_kind: 'schedule_daily',
        trigger_config: { daily_time: '21:00' },
        action_kind: 'generate_usage_report',
        action_config: { range: '24h' },
        catch_up_policy: 'run_once',
        cooldown_minutes: 60,
      },
      {
        id: 'rul_quota_80_alert',
        name: '订阅额度 80% 高水位预警',
        description: '当本机任一 AI 账号 5h 或每周额度使用率达到 80% 时自动发送去重预警通知（同一重置周期内不重复轰炸）。',
        trigger_kind: 'quota_threshold',
        trigger_config: { threshold_percent: 80, provider: 'all' },
        action_kind: 'create_quota_alert',
        action_config: {},
        catch_up_policy: 'run_once',
        cooldown_minutes: 180,
      },
      {
        id: 'rul_agent_failed_notify',
        name: 'Agent 任务失败即时提醒',
        description: '当受管智能体运行异常退出时，自动收集退出码与错误摘要推送至通知中心。',
        trigger_kind: 'agent_run_failed',
        trigger_config: {},
        action_kind: 'summarize_run_result',
        action_config: {},
        catch_up_policy: 'skip',
        cooldown_minutes: 0,
      },
      {
        id: 'rul_agent_completed_digest',
        name: 'Agent 任务完成结果自动整理',
        description: '当智能体任务执行成功时，自动提取版本化输出产物摘要并归档至通知中心。',
        trigger_kind: 'agent_run_completed',
        trigger_config: {},
        action_kind: 'summarize_run_result',
        action_config: {},
        catch_up_policy: 'skip',
        cooldown_minutes: 0,
      },
    ];

    const stmt = this.db.prepare(
      `INSERT INTO automation_rules (
        id, name, description, enabled, trigger_kind, trigger_config_json,
        action_kind, action_config_json, require_approval, catch_up_policy,
        cooldown_minutes, last_run_at, next_run_at, last_status, created_at, updated_at
      ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, 0, ?, ?, NULL, ?, 'idle', ?, ?)`,
    );

    for (const r of defaults) {
      const nextRunAt = this.computeNextScheduleIso(r.trigger_kind, r.trigger_config, now);
      stmt.run(
        r.id,
        r.name,
        r.description,
        r.trigger_kind,
        JSON.stringify(r.trigger_config),
        r.action_kind,
        JSON.stringify(r.action_config),
        r.catch_up_policy,
        r.cooldown_minutes,
        nextRunAt,
        nowIso,
        nowIso,
      );
    }
  }

  public getAutomationRule(id: string): AutomationRuleRecord | null {
    const row = this.db.prepare('SELECT * FROM automation_rules WHERE id = ?').get(id) as
      | {
          id: string;
          name: string;
          description: string | null;
          enabled: number;
          trigger_kind: AutomationTriggerKind;
          trigger_config_json: string;
          action_kind: AutomationActionKind;
          action_config_json: string;
          require_approval: number;
          catch_up_policy: CatchUpPolicy;
          cooldown_minutes: number;
          last_run_at: string | null;
          next_run_at: string | null;
          last_status: AutomationRunStatus;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      enabled: Boolean(row.enabled),
      trigger_kind: row.trigger_kind,
      trigger_config: JSON.parse(row.trigger_config_json) as Record<string, unknown>,
      action_kind: row.action_kind,
      action_config: JSON.parse(row.action_config_json) as Record<string, unknown>,
      require_approval: Boolean(row.require_approval),
      catch_up_policy: row.catch_up_policy,
      cooldown_minutes: row.cooldown_minutes,
      last_run_at: row.last_run_at,
      next_run_at: row.next_run_at,
      last_status: row.last_status,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  public listAutomationRules(): AutomationRuleRecord[] {
    const rows = this.db
      .prepare('SELECT id FROM automation_rules ORDER BY created_at ASC')
      .all() as Array<{ id: string }>;
    return rows.map((r) => this.getAutomationRule(r.id)!);
  }

  public createAutomationRule(input: CreateAutomationRuleInput, restoredId?: string): AutomationRuleRecord {
    const id = restoredId ?? `rul_${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date();
    const nowIso = now.toISOString();
    const forceApproval = input.action_kind === 'dispatch_agent_task' ? true : input.require_approval;
    const nextRunAt = input.enabled ? this.computeNextScheduleIso(input.trigger_kind, input.trigger_config, now) : null;

    this.db
      .prepare(
        `INSERT INTO automation_rules (
          id, name, description, enabled, trigger_kind, trigger_config_json,
          action_kind, action_config_json, require_approval, catch_up_policy,
          cooldown_minutes, last_run_at, next_run_at, last_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'idle', ?, ?)`,
      )
      .run(
        id,
        input.name.trim(),
        input.description?.trim() || null,
        input.enabled ? 1 : 0,
        input.trigger_kind,
        JSON.stringify(input.trigger_config),
        input.action_kind,
        JSON.stringify(input.action_config),
        forceApproval ? 1 : 0,
        input.catch_up_policy,
        input.cooldown_minutes,
        nextRunAt,
        nowIso,
        nowIso,
      );

    return this.getAutomationRule(id)!;
  }

  public updateAutomationRule(id: string, patch: UpdateAutomationRuleInput): AutomationRuleRecord | null {
    const current = this.getAutomationRule(id);
    if (!current) return null;

    const now = new Date();
    const nowIso = now.toISOString();
    const nextEnabled = patch.enabled ?? current.enabled;
    const nextTriggerCfg = patch.trigger_config ?? current.trigger_config;
    const nextActionCfg = patch.action_config ?? current.action_config;
    const nextApproval =
      current.action_kind === 'dispatch_agent_task' ? true : (patch.require_approval ?? current.require_approval);
    const nextRunAt = nextEnabled
      ? this.computeNextScheduleIso(current.trigger_kind, nextTriggerCfg, now)
      : null;

    this.db
      .prepare(
        `UPDATE automation_rules
         SET name = ?, description = ?, enabled = ?, trigger_config_json = ?,
             action_config_json = ?, require_approval = ?, catch_up_policy = ?,
             cooldown_minutes = ?, next_run_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name?.trim() || current.name,
        patch.description !== undefined ? patch.description : current.description,
        nextEnabled ? 1 : 0,
        JSON.stringify(nextTriggerCfg),
        JSON.stringify(nextActionCfg),
        nextApproval ? 1 : 0,
        patch.catch_up_policy ?? current.catch_up_policy,
        patch.cooldown_minutes ?? current.cooldown_minutes,
        nextRunAt,
        nowIso,
        id,
      );

    return this.getAutomationRule(id);
  }

  public deleteAutomationRule(id: string): boolean {
    const res = this.db.prepare('DELETE FROM automation_rules WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  public listAutomationRuns(limit = 50): AutomationRunRecord[] {
    return this.db
      .prepare('SELECT * FROM automation_runs ORDER BY started_at DESC LIMIT ?')
      .all(limit) as AutomationRunRecord[];
  }

  public createNotification(input: {
    severity: NotificationRecord['severity'];
    category: NotificationRecord['category'];
    title: string;
    body: string;
    reportMarkdown?: string | null;
    sourceRuleId?: string | null;
  }): { notification: NotificationRecord; event: EventEnvelope } {
    return this.inTransaction(() => {
      const id = `ntf_${crypto.randomBytes(5).toString('hex')}`;
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO notifications (
            id, severity, category, title, body, report_markdown, is_read, source_rule_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        )
        .run(
          id,
          input.severity,
          input.category,
          input.title,
          input.body,
          input.reportMarkdown ?? null,
          input.sourceRuleId ?? null,
          now,
        );

      const notification: NotificationRecord = {
        id,
        severity: input.severity,
        category: input.category,
        title: input.title,
        body: input.body,
        report_markdown: input.reportMarkdown ?? null,
        is_read: false,
        source_rule_id: input.sourceRuleId ?? null,
        created_at: now,
      };

      const event = this.appendEvent({
        type: 'notification.created',
        subject: { type: 'notification', id },
        payload: {
          severity: notification.severity,
          category: notification.category,
          title: notification.title,
        },
      });

      return { notification, event };
    });
  }

  public listNotifications(opts?: { unreadOnly?: boolean; limit?: number }): NotificationRecord[] {
    const limit = opts?.limit ?? 60;
    const rows = (
      opts?.unreadOnly
        ? this.db
            .prepare('SELECT * FROM notifications WHERE is_read = 0 ORDER BY created_at DESC LIMIT ?')
            .all(limit)
        : this.db.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT ?').all(limit)
    ) as Array<{
      id: string;
      severity: NotificationRecord['severity'];
      category: NotificationRecord['category'];
      title: string;
      body: string;
      report_markdown: string | null;
      is_read: number;
      source_rule_id: string | null;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      severity: r.severity,
      category: r.category,
      title: r.title,
      body: r.body,
      report_markdown: r.report_markdown,
      is_read: Boolean(r.is_read),
      source_rule_id: r.source_rule_id,
      created_at: r.created_at,
    }));
  }

  public getUnreadNotificationCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) as c FROM notifications WHERE is_read = 0').get() as { c: number };
    return row?.c ?? 0;
  }

  public markNotificationRead(id: string): boolean {
    const res = this.db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  public markAllNotificationsRead(): number {
    const res = this.db.prepare('UPDATE notifications SET is_read = 1 WHERE is_read = 0').run();
    return Number(res.changes);
  }

  public generateUsageReportMarkdown(range: TimeRange = '24h'): {
    title: string;
    summary: string;
    markdown: string;
  } {
    const tel = this.getTelemetryDashboard(range, 'all');
    const quotas = this.listLatestQuotas();
    const workspaces = this.listWorkspaces();
    const tasks = this.listTasks();
    const succeededTasks = tasks.filter((t) => t.status === 'succeeded').length;
    const dateStr = new Date().toISOString().slice(0, 10);
    const rangeLabel = range === '24h' ? '近 24 小时' : range === '7d' ? '近 7 天' : range === '30d' ? '近 30 天' : '全量历史';

    const companyRows = tel.companies
      .map(
        (c) =>
          `| **${c.name}** | ${c.requests.toLocaleString()} | ${(c.total_tokens / 1_000_000).toFixed(2)}M | ${c.cache_hit_percent}% | $${c.estimated_cost_usd.toFixed(2)} | ${
            c.quota_weekly_percent !== null ? `${c.quota_weekly_percent}%` : c.quota_5h_percent !== null ? `${c.quota_5h_percent}%` : '未知'
          } |`,
      )
      .join('\n');

    const topModelsRows =
      tel.distributions.length > 0
        ? tel.distributions
            .map(
              (d) =>
                `- **${d.model}** (${d.provider})：\`${d.tokens.toLocaleString()}\` Tokens (${d.token_percent}%) · 等效 \`$${d.cost_usd.toFixed(2)}\``,
            )
            .join('\n')
        : '- 当前时间窗口内暂无模型调用记录。';

    const quotaWarnings = quotas.filter((q) => (q.percent_used ?? 0) >= 80 && !q.stale);
    const quotaSection =
      quotaWarnings.length > 0
        ? quotaWarnings
            .map(
              (q) =>
                `- ⚠️ **${q.provider.toUpperCase()} (${q.quota_scope} / ${q.window_id})**：已用 **${q.percent_used}%**${
                  q.reset_at ? `，重置时间 \`${q.reset_at}\`` : ''
                }`,
            )
            .join('\n')
        : '- 所有已连接平台额度均处于安全水位（< 80%）。';

    const wsSection =
      workspaces.length > 0
        ? workspaces
            .map(
              (w) =>
                `- **${w.name}** (\`${w.root_path}\`)：任务完成度 **${w.progress.percent}%** (${w.progress.completed_items}/${
                  w.progress.completed_items + w.progress.pending_items
                }) · 已索引文档 ${w.doc_count} 份 · 上下文版本 v${w.latest_manifest_version}`,
            )
            .join('\n')
        : '- 尚未关联本地项目工作空间。';

    const summary = `${rangeLabel}共调用 ${tel.requests_card.total.toLocaleString()} 次，累计 ${(
      tel.tokens_card.total / 1_000_000
    ).toFixed(2)}M Tokens（缓存命中率 ${tel.tokens_card.cache_hit_percent}%），等效 API 费用 $${tel.cost_card.total_usd.toFixed(2)}，已确认实付 $${tel.cost_card.confirmed_actual_usd.toFixed(2)}。`;

    const markdown = [
      `# Nexus AI（智枢）统一使用报告 · ${dateStr} (${rangeLabel})`,
      '',
      `> 数据口径说明：Token 与模型分布源自本机实测会话记录（\`reported\`），等效美元由模型中心公开参考单价独立推导（\`estimated\`），已确认实付来自费用账本，绝不混加。`,
      '',
      '## 1. 核心指标总览',
      `- **总请求次数**：\`${tel.requests_card.total.toLocaleString()}\` 次（成功 ${tel.requests_card.succeeded} / 失败运行 ${tel.requests_card.failed}）`,
      `- **累计有效 Token**：\`${tel.tokens_card.total.toLocaleString()}\`（输入含缓存 ${tel.tokens_card.input_display.toLocaleString()} · 输出 ${tel.tokens_card.output_display.toLocaleString()} · 缓存命中率 **${tel.tokens_card.cache_hit_percent}%**）`,
      `- **费用核算**：等效 API 估算 \`$${tel.cost_card.total_usd.toFixed(2)}\` · 已确认账单实付 \`$${tel.cost_card.confirmed_actual_usd.toFixed(2)}\``,
      `- **智能体协作**：累计已完成任务 \`${succeededTasks}\` 项`,
      '',
      '## 2. 三大 AI 公司独立分栏统计',
      '| 平台 / 公司 | 请求次数 | 累计 Token | 缓存命中率 | 等效估算 (USD) | 当前主额度已用 |',
      '|---|---:|---:|---:|---:|---:|',
      companyRows,
      '',
      '## 3. 主力模型消耗分布',
      topModelsRows,
      '',
      '## 4. 额度水位与预警',
      quotaSection,
      '',
      '## 5. 工作空间研发进度',
      wsSection,
    ].join('\n');

    return {
      title: `AI 使用日报 (${dateStr} · ${rangeLabel})`,
      summary,
      markdown,
    };
  }

  /**
   * Executes a single automation rule with A11 idempotency deduplication, cooldown guard,
   * and mandatory approval gating for external agent task dispatch.
   */
  public executeAutomationRule(
    ruleId: string,
    opts: {
      triggerSource: 'schedule' | 'catch_up' | 'event' | 'manual';
      dedupKey?: string;
      eventPayload?: Record<string, unknown>;
      now?: Date;
    },
  ): { run: AutomationRunRecord; notification?: NotificationRecord; events: EventEnvelope[] } {
    const rule = this.getAutomationRule(ruleId);
    if (!rule) {
      const err = new Error('AUTOMATION_RULE_NOT_FOUND');
      (err as Error & { code?: string }).code = 'NOT_FOUND';
      throw err;
    }

    const now = opts.now ?? new Date();
    const nowIso = now.toISOString();
    const defaultDedup =
      opts.triggerSource === 'manual'
        ? `manual:${rule.id}:${now.getTime()}`
        : `${rule.id}:${opts.triggerSource}:${nowIso.slice(0, 13)}`;
    const dedupKey = opts.dedupKey ?? defaultDedup;

    // A11 Dedup check (non-manual runs never duplicate an already succeeded/awaiting_approval dedup_key)
    if (opts.triggerSource !== 'manual') {
      const dup = this.db
        .prepare(
          `SELECT id FROM automation_runs
           WHERE rule_id = ? AND dedup_key = ? AND status IN ('succeeded', 'awaiting_approval')
           LIMIT 1`,
        )
        .get(rule.id, dedupKey) as { id: string } | undefined;

      if (dup) {
        const skippedId = `arn_${crypto.randomBytes(5).toString('hex')}`;
        const summary = `幂等去重保护：相同触发窗口 (${dedupKey}) 已执行过，跳过重复动作`;
        this.db
          .prepare(
            `INSERT INTO automation_runs (
              id, rule_id, rule_name, trigger_source, dedup_key, status,
              summary, report_markdown, related_task_id, started_at, finished_at
            ) VALUES (?, ?, ?, ?, ?, 'skipped_dedup', ?, NULL, NULL, ?, ?)`,
          )
          .run(skippedId, rule.id, rule.name, opts.triggerSource, dedupKey, summary, nowIso, nowIso);

        const skippedRun = this.db
          .prepare('SELECT * FROM automation_runs WHERE id = ?')
          .get(skippedId) as AutomationRunRecord;
        return { run: skippedRun, events: [] };
      }

      // Cooldown window check for non-manual triggers
      if (rule.cooldown_minutes > 0 && rule.last_run_at) {
        const elapsedMs = now.getTime() - Date.parse(rule.last_run_at);
        if (elapsedMs >= 0 && elapsedMs < rule.cooldown_minutes * 60 * 1000) {
          const skippedId = `arn_${crypto.randomBytes(5).toString('hex')}`;
          const summary = `冷却期保护：距上次执行未满 ${rule.cooldown_minutes} 分钟，已跳过重复触发`;
          this.db
            .prepare(
              `INSERT INTO automation_runs (
                id, rule_id, rule_name, trigger_source, dedup_key, status,
                summary, report_markdown, related_task_id, started_at, finished_at
              ) VALUES (?, ?, ?, ?, ?, 'skipped_dedup', ?, NULL, NULL, ?, ?)`,
            )
            .run(skippedId, rule.id, rule.name, opts.triggerSource, dedupKey, summary, nowIso, nowIso);
          const skippedRun = this.db
            .prepare('SELECT * FROM automation_runs WHERE id = ?')
            .get(skippedId) as AutomationRunRecord;
          return { run: skippedRun, events: [] };
        }
      }
    }

    const events: EventEnvelope[] = [];
    let status: AutomationRunRecord['status'] = 'succeeded';
    let summary = '';
    let reportMarkdown: string | null = null;
    let relatedTaskId: string | null = null;
    let createdNotif: NotificationRecord | undefined;

    try {
      if (rule.action_kind === 'generate_usage_report') {
        const rangeCfg = rule.action_config.range;
        const range: TimeRange =
          rangeCfg === '7d' || rangeCfg === '30d' || rangeCfg === 'all' ? rangeCfg : '24h';
        const rep = this.generateUsageReportMarkdown(range);
        summary = rep.summary;
        reportMarkdown = rep.markdown;
        const n = this.createNotification({
          severity: 'info',
          category: 'report',
          title: rep.title,
          body: rep.summary,
          reportMarkdown: rep.markdown,
          sourceRuleId: rule.id,
        });
        createdNotif = n.notification;
        events.push(n.event);
      } else if (rule.action_kind === 'create_quota_alert') {
        const threshold = Number(rule.trigger_config.threshold_percent ?? 80);
        const providerFilter = String(rule.trigger_config.provider ?? 'all');
        const quotas = this.listLatestQuotas().filter((q) => {
          if (q.stale || q.percent_used === null) return false;
          if (providerFilter !== 'all' && q.provider !== providerFilter) return false;
          return q.percent_used >= threshold;
        });

        if (quotas.length === 0) {
          summary = `额度巡检通过：当前无账号超过 ${threshold}% 预警线。`;
        } else {
          const lines = quotas.map(
            (q) =>
              `${q.provider.toUpperCase()} (${q.window_id}) 已使用 ${q.percent_used}%${
                q.reset_at ? `，重置于 ${new Date(q.reset_at).toLocaleString()}` : ''
              }`,
          );
          summary = `检测到 ${quotas.length} 项高水位额度：${lines.join('；')}`;
          const maxPct = Math.max(...quotas.map((q) => q.percent_used ?? 0));
          const n = this.createNotification({
            severity: maxPct >= 95 ? 'error' : 'warning',
            category: 'quota',
            title: `AI 额度预警（最高已用 ${maxPct}%）`,
            body: summary,
            sourceRuleId: rule.id,
          });
          createdNotif = n.notification;
          events.push(n.event);
        }
      } else if (rule.action_kind === 'summarize_run_result') {
        const runId = typeof opts.eventPayload?.run_id === 'string' ? opts.eventPayload.run_id : null;
        const targetRun = runId ? this.getRun(runId) : (this.listRuns(1)[0] ?? null);
        if (!targetRun) {
          summary = '当前暂无可归档的 Agent 运行记录。';
        } else {
          const task = this.getTask(targetRun.task_id);
          const arts = this.listArtifacts(targetRun.task_id);
          const isFailed = targetRun.status === 'failed';
          summary = isFailed
            ? `任务「${task?.title ?? targetRun.task_id}」执行失败 (exit=${targetRun.exit_code ?? 'N/A'})：${
                targetRun.error_message ?? '请检查终端日志'
              }`
            : `任务「${task?.title ?? targetRun.task_id}」已完成（Agent: ${targetRun.agent_name}），产出 ${arts.length} 份版本化交接产物。`;
          reportMarkdown =
            arts.length > 0
              ? `# 任务产物摘要：${task?.title ?? targetRun.task_id}\n\n- **Agent**：${targetRun.agent_name}\n- **SHA-256**：\`${arts[0]!.sha256}\`\n\n\`\`\`markdown\n${arts[0]!.content.slice(0, 4000)}\n\`\`\``
              : null;
          const n = this.createNotification({
            severity: isFailed ? 'error' : 'success',
            category: 'agent',
            title: isFailed
              ? `Agent 任务失败：${task?.title ?? targetRun.task_id}`
              : `Agent 任务完成：${task?.title ?? targetRun.task_id}`,
            body: summary,
            reportMarkdown,
            sourceRuleId: rule.id,
          });
          createdNotif = n.notification;
          events.push(n.event);
        }
      } else if (rule.action_kind === 'snapshot_workspace_progress') {
        const workspaces = this.listWorkspaces();
        for (const ws of workspaces) {
          this.indexWorkspace(ws.id);
        }
        const refreshed = this.listWorkspaces();
        summary =
          refreshed.length > 0
            ? `已同步 ${refreshed.length} 个工作空间进度：${refreshed
                .map((w) => `${w.name} (${w.progress.percent}%)`)
                .join(' · ')}`
            : '当前暂无已关联的工作空间。';
        const n = this.createNotification({
          severity: 'info',
          category: 'workspace',
          title: '项目工作空间进度巡检完成',
          body: summary,
          sourceRuleId: rule.id,
        });
        createdNotif = n.notification;
        events.push(n.event);
      } else if (rule.action_kind === 'dispatch_agent_task') {
        // Security boundary: automated agent task dispatch MUST require explicit user approval!
        const agents = this.listAgents();
        const requestedAgentId =
          typeof rule.action_config.agent_id === 'string' && rule.action_config.agent_id
            ? rule.action_config.agent_id
            : agents[0]?.id;
        if (!requestedAgentId) {
          status = 'failed';
          summary = '未找到可用 Agent，无法创建待审批自动化任务。';
        } else {
          const goal =
            typeof rule.action_config.goal === 'string' && rule.action_config.goal.trim()
              ? rule.action_config.goal.trim()
              : `由自动化规则「${rule.name}」触发的例行检查任务`;
          const createdTask = this.createTask({
            title: `[自动化待审批] ${rule.name}`,
            goal,
            agentId: requestedAgentId,
            priority: 'normal',
            requireApproval: true,
            dependsOn: [],
            autoQueue: true,
          });
          relatedTaskId = createdTask.task.id;
          events.push(...createdTask.events);
          status = 'awaiting_approval';
          summary = `已创建受控 Agent 任务「${createdTask.task.title}」并进入人工待审批队列（未经批准不会执行外部命令）。`;
          const n = this.createNotification({
            severity: 'warning',
            category: 'agent',
            title: `自动化请求审批：${rule.name}`,
            body: summary,
            sourceRuleId: rule.id,
          });
          createdNotif = n.notification;
          events.push(n.event);
        }
      }
    } catch (err) {
      status = 'failed';
      summary = err instanceof Error ? err.message : String(err);
    }

    const finishedIso = new Date().toISOString();
    const runId = `arn_${crypto.randomBytes(5).toString('hex')}`;
    const nextRunAt = rule.enabled
      ? this.computeNextScheduleIso(rule.trigger_kind, rule.trigger_config, now)
      : null;

    this.inTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO automation_runs (
            id, rule_id, rule_name, trigger_source, dedup_key, status,
            summary, report_markdown, related_task_id, started_at, finished_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          runId,
          rule.id,
          rule.name,
          opts.triggerSource,
          dedupKey,
          status,
          summary,
          reportMarkdown,
          relatedTaskId,
          nowIso,
          finishedIso,
        );

      this.db
        .prepare(
          `UPDATE automation_rules
           SET last_run_at = ?, next_run_at = COALESCE(?, next_run_at), last_status = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(nowIso, nextRunAt, status, finishedIso, rule.id);

      events.push(
        this.appendEvent({
          type: 'automation.executed',
          subject: { type: 'automation_rule', id: rule.id },
          payload: { run_id: runId, status, trigger_source: opts.triggerSource, summary },
        }),
      );
    });

    const run = this.db.prepare('SELECT * FROM automation_runs WHERE id = ?').get(runId) as AutomationRunRecord;
    return { run, ...(createdNotif ? { notification: createdNotif } : {}), events };
  }

  /**
   * A11: Evaluates due scheduled rules and handles sleep/offline wake-up safely:
   * - 'run_once' consolidates missed occurrences into a SINGLE catch-up run and advances next_run_at into the future.
   * - 'skip' skips missed occurrences during sleep and advances next_run_at into the future.
   */
  public evaluateDueSchedules(now: Date = new Date()): {
    runs: AutomationRunRecord[];
    events: EventEnvelope[];
  } {
    const nowIso = now.toISOString();
    const dueRules = this.listAutomationRules().filter(
      (r) =>
        r.enabled &&
        (r.trigger_kind === 'schedule_daily' || r.trigger_kind === 'schedule_interval') &&
        r.next_run_at !== null &&
        r.next_run_at <= nowIso,
    );

    const runs: AutomationRunRecord[] = [];
    const events: EventEnvelope[] = [];

    for (const rule of dueRules) {
      const dueMs = Date.parse(rule.next_run_at!);
      const lagMs = now.getTime() - dueMs;
      const isCatchUp = lagMs > 5 * 60 * 1000;
      const futureNextIso = this.computeNextScheduleIso(rule.trigger_kind, rule.trigger_config, now);

      if (isCatchUp && rule.catch_up_policy === 'skip') {
        const skippedId = `arn_${crypto.randomBytes(5).toString('hex')}`;
        const summary = `设备休眠/离线恢复：按 skip 策略跳过逾期计划 (${rule.next_run_at})，已对齐至下一未来周期`;
        this.db
          .prepare(
            `INSERT INTO automation_runs (
              id, rule_id, rule_name, trigger_source, dedup_key, status,
              summary, report_markdown, related_task_id, started_at, finished_at
            ) VALUES (?, ?, ?, 'catch_up', ?, 'skipped_dedup', ?, NULL, NULL, ?, ?)`,
          )
          .run(skippedId, rule.id, rule.name, `skip:${rule.id}:${rule.next_run_at}`, summary, nowIso, nowIso);
        this.db
          .prepare(
            `UPDATE automation_rules SET next_run_at = ?, last_status = 'skipped_dedup', updated_at = ? WHERE id = ?`,
          )
          .run(futureNextIso, nowIso, rule.id);
        const skippedRun = this.db
          .prepare('SELECT * FROM automation_runs WHERE id = ?')
          .get(skippedId) as AutomationRunRecord;
        runs.push(skippedRun);
        continue;
      }

      // Advance next_run_at first to prevent re-entrant firing, then execute at most ONCE!
      this.db
        .prepare('UPDATE automation_rules SET next_run_at = ?, updated_at = ? WHERE id = ?')
        .run(futureNextIso, nowIso, rule.id);

      const bucketKey =
        rule.trigger_kind === 'schedule_daily' ? nowIso.slice(0, 10) : `${nowIso.slice(0, 16)}`;
      const res = this.executeAutomationRule(rule.id, {
        triggerSource: isCatchUp ? 'catch_up' : 'schedule',
        dedupKey: `sched:${rule.id}:${bucketKey}`,
        now,
      });
      runs.push(res.run);
      events.push(...res.events);
    }

    return { runs, events };
  }

  public exportConfiguration() {
    const models = this.modelDefinitions().filter((model) => model.is_custom)
      .map(({ is_custom, updated_at, ...model }) => model);
    return portableConfiguration(this.getSettings(), models, this.listPrompts(), this.listAutomationRules());
  }

  public importConfiguration(data: Configuration, actorClientId: string, requestId: string) {
    return this.inTransaction(() => {
      const local = this.exportConfiguration();
      const summary: ImportSummary = { settings_changed: false, models_changed: 0, prompts_changed: 0, rules_changed: 0 };
      const events: EventEnvelope[] = [];
      const conflict = () => { throw new Error('CONFIGURATION_CONFLICT'); };
      for (const items of [data.models_catalog, data.prompts, data.automation_rules]) {
        if (new Set(items.map((item) => item.id)).size !== items.length) conflict();
      }

      // A snapshot cannot turn off redaction on the receiving device.
      const settings = { ...data.settings, privacy_redact_logs: local.settings.privacy_redact_logs || data.settings.privacy_redact_logs };
      if (!isDeepStrictEqual(settings, local.settings)) {
        events.push(this.updateSettings(settings, actorClientId, requestId).event);
        summary.settings_changed = true;
      }

      const modelKey = (m: UpsertModelInput) => JSON.stringify([m.provider.toLowerCase(), m.model_id.toLowerCase()]);
      const definitions = this.modelDefinitions();
      const keys = new Set<string>();
      for (const model of data.models_catalog) {
        const key = modelKey(model);
        const matches = definitions.filter((m) => modelKey(m) === key || m.id === model.id);
        const current = matches[0];
        if (keys.has(key) || matches.length > 1 || (current && (!current.is_custom || modelKey(current) !== key))) conflict();
        keys.add(key);
        const next = { ...model, id: current?.id ?? model.id };
        if (isDeepStrictEqual(next, local.models_catalog.find((m) => m.id === next.id))) continue;
        events.push(this.writeModel(next));
        summary.models_changed++;
      }

      // Prefer stable IDs. Merge by title only if it identifies one unclaimed
      // template on both sides, so same-titled templates round-trip separately.
      const ids = new Set(data.prompts.map((p) => p.id));
      const titles = new Map<string, number>();
      for (const p of data.prompts) titles.set(p.title, (titles.get(p.title) ?? 0) + 1);
      const byId = new Map(local.prompts.map((p) => [p.id, p]));
      for (const prompt of data.prompts) {
        let current = byId.get(prompt.id);
        if (!current && titles.get(prompt.title) === 1) {
          const matches = local.prompts.filter((p) => p.title === prompt.title && !ids.has(p.id));
          if (matches.length > 1) conflict();
          current = matches[0];
        }
        const next = {
          ...prompt, id: current?.id ?? prompt.id,
          shared_with_extension: Boolean(current?.shared_with_extension && prompt.shared_with_extension),
        };
        if (isDeepStrictEqual(next, current)) continue;
        const result = current
          ? this.updatePrompt(current.id, { ...next, change_note: 'JSON import' })!
          : this.createPrompt(next, next.id);
        events.push(result.event);
        summary.prompts_changed++;
      }

      for (const rule of data.automation_rules) {
        const current = local.automation_rules.find((r) => r.id === rule.id);
        if (current && (current.action_kind !== rule.action_kind || current.trigger_kind !== rule.trigger_kind)) conflict();
        if (isDeepStrictEqual(rule, current)) continue;
        // New or changed dispatch rules need explicit re-enablement on this device.
        const next = rule.action_kind === 'dispatch_agent_task' ? { ...rule, enabled: false, require_approval: true } : rule;
        if (isDeepStrictEqual(next, current)) continue;
        if (current) this.updateAutomationRule(current.id, next);
        else this.createAutomationRule(next, next.id);
        summary.rules_changed++;
      }

      if (Object.values(summary).some(Boolean)) {
        events.push(this.appendEvent({
          type: 'configuration.imported', subject: { type: 'settings', id: 'global' },
          correlation_id: requestId, payload: { ...summary },
        }));
        this.recordAudit({ actorClientId, requestId, action: 'configuration.import', targetType: 'settings',
          targetId: 'global', decision: 'allow', details: { ...summary } });
      }
      return { summary, events };
    });
  }

  public cleanupHistory(actorClientId: string, requestId: string) {
    return this.inTransaction(() => {
      const cutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
      const summary: CleanupSummary = {
        cutoff,
        read_notifications_deleted: Number(this.db.prepare('DELETE FROM notifications WHERE is_read = 1').run().changes),
        run_logs_deleted: Number(this.db.prepare('DELETE FROM run_logs WHERE occurred_at < ?').run(cutoff).changes),
      };
      const event = this.appendEvent({
        type: 'maintenance.cleaned', subject: { type: 'database', id: 'history' },
        correlation_id: requestId, payload: { ...summary },
      });
      this.recordAudit({ actorClientId, requestId, action: 'maintenance.cleanup', targetType: 'database',
        targetId: 'history', decision: 'allow', details: { ...summary } });
      return { summary, events: [event] };
    });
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
