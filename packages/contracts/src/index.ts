import { z } from 'zod';
import { APP_VERSION } from './ui.js';
export { APP_VERSION, CONFIG_MAX_BYTES, DEFAULT_DASHBOARD_CARDS } from './ui.js';

export const PROTOCOL_VERSION = 1 as const;

export const ImplementationStatusSchema = z.enum([
  'implemented',
  'partial',
  'not_implemented',
  'awaiting_provider',
]);
export type ImplementationStatus = z.infer<typeof ImplementationStatusSchema>;

export const MeasurementSchema = z.enum([
  'reported',
  'observed',
  'manual',
  'estimated',
  'unknown',
]);
export type Measurement = z.infer<typeof MeasurementSchema>;

export const CoverageSchema = z.enum(['complete', 'partial', 'unknown']);
export type Coverage = z.infer<typeof CoverageSchema>;

export const ModuleIdSchema = z.enum([
  'overview',
  'usage',
  'agents',
  'models',
  'prompts',
  'automations',
  'workspaces',
  'settings',
]);
export type ModuleId = z.infer<typeof ModuleIdSchema>;

export const ThemeSchema = z.enum(['dark', 'light']);
export type Theme = z.infer<typeof ThemeSchema>;

export const LocaleSchema = z.enum(['zh-CN', 'en-US']);
export type Locale = z.infer<typeof LocaleSchema>;

export const TimeRangeSchema = z.enum(['24h', '7d', '30d', 'all']);
export type TimeRange = z.infer<typeof TimeRangeSchema>;

export const ErrorCodeSchema = z.enum([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'IDEMPOTENCY_CONFLICT',
  'VERSION_CONFLICT',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  retryable: z.boolean(),
  request_id: z.string(),
  details: z.record(z.unknown()).optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const EventTypeSchema = z.enum([
  'service.started',
  'settings.updated',
  'client.paired',
  'client.revoked',
  'pairing.requested',
  'backup.completed',
  'configuration.imported',
  'maintenance.cleaned',
  'connection.changed',
  'collection.completed',
  'usage.changed',
  'quota.changed',
  'agent.status_changed',
  'task.changed',
  'run.started',
  'run.log_appended',
  'run.finished',
  'approval.requested',
  'approval.resolved',
  'model.updated',
  'prompt.updated',
  'workspace.changed',
  'context_manifest.created',
  'automation.executed',
  'notification.created',
]);
export type EventType = z.infer<typeof EventTypeSchema>;

export const EventEnvelopeSchema = z.object({
  event_id: z.string(),
  sequence: z.number().int().nonnegative(),
  data_generation: z.string(),
  type: EventTypeSchema,
  schema_version: z.literal(1),
  occurred_at: z.string(),
  subject: z.object({
    type: z.string(),
    id: z.string(),
  }),
  correlation_id: z.string().optional(),
  payload: z.record(z.unknown()),
});
export type EventEnvelope = z.infer<typeof EventEnvelopeSchema>;

export const DashboardCardConfigSchema = z.object({
  id: z.string(),
  visible: z.boolean(),
  order: z.number().int().nonnegative(),
});
export type DashboardCardConfig = z.infer<typeof DashboardCardConfigSchema>;

export const SettingsSchema = z.object({
  version: z.number().int().nonnegative(),
  theme: ThemeSchema,
  locale: LocaleSchema,
  timezone: z.string().min(1),
  dashboard_time_range: TimeRangeSchema,
  dashboard_cards: z.array(DashboardCardConfigSchema),
  privacy_redact_logs: z.boolean(),
  notifications_enabled: z.boolean(),
  auto_start_service: z.boolean(),
  updated_at: z.string(),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const UpdateSettingsInputSchema = z.object({
  expected_version: z.number().int().nonnegative().optional(),
  theme: ThemeSchema.optional(),
  locale: LocaleSchema.optional(),
  timezone: z.string().min(1).optional(),
  dashboard_time_range: TimeRangeSchema.optional(),
  dashboard_cards: z.array(DashboardCardConfigSchema).optional(),
  privacy_redact_logs: z.boolean().optional(),
  notifications_enabled: z.boolean().optional(),
  auto_start_service: z.boolean().optional(),
});
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsInputSchema>;

export const ClientKindSchema = z.enum(['desktop', 'extension']);
export type ClientKind = z.infer<typeof ClientKindSchema>;

export const ClientStatusSchema = z.enum(['active', 'revoked']);
export type ClientStatus = z.infer<typeof ClientStatusSchema>;

export const ClientRecordSchema = z.object({
  client_id: z.string(),
  kind: ClientKindSchema,
  name: z.string(),
  browser: z.string().nullable(),
  extension_origin: z.string().nullable(),
  scopes: z.array(z.string()),
  status: ClientStatusSchema,
  created_at: z.string(),
  last_seen_at: z.string().nullable(),
});
export type ClientRecord = z.infer<typeof ClientRecordSchema>;

export const PairingStatusSchema = z.enum(['pending', 'approved', 'rejected', 'expired']);
export type PairingStatus = z.infer<typeof PairingStatusSchema>;

export const PairingRequestRecordSchema = z.object({
  pairing_id: z.string(),
  code: z.string(),
  kind: ClientKindSchema,
  name: z.string(),
  browser: z.string().nullable(),
  extension_origin: z.string().nullable(),
  requested_scopes: z.array(z.string()),
  status: PairingStatusSchema,
  created_at: z.string(),
  expires_at: z.string(),
});
export type PairingRequestRecord = z.infer<typeof PairingRequestRecordSchema>;

export const CreatePairingInputSchema = z.object({
  kind: z.literal('extension').default('extension'),
  name: z.string().min(1).max(80),
  browser: z.string().max(40).nullable().optional(),
  extension_origin: z.string().max(200).nullable().optional(),
  requested_scopes: z.array(z.enum(['prompts.read', 'observations.submit', 'overview.read'])).default(['prompts.read', 'observations.submit', 'overview.read']),
});
export type CreatePairingInput = z.infer<typeof CreatePairingInputSchema>;

export const PairingDecisionInputSchema = z.object({
  decision: z.enum(['approve', 'reject']),
});
export type PairingDecisionInput = z.infer<typeof PairingDecisionInputSchema>;

export const MetricValueSchema = z.object({
  value: z.number().nullable(),
  unit: z.string(),
  measurement: MeasurementSchema,
  coverage: CoverageSchema,
  source_label: z.string(),
  reason: z.string().optional(),
  as_of: z.string().nullable(),
});
export type MetricValue = z.infer<typeof MetricValueSchema>;

export const ModuleStatusSummarySchema = z.object({
  id: ModuleIdSchema,
  status: ImplementationStatusSchema,
  target_version: z.string(),
  note: z.string(),
});
export type ModuleStatusSummary = z.infer<typeof ModuleStatusSummarySchema>;

export const ServiceHealthSchema = z.object({
  status: z.enum(['healthy', 'degraded', 'recovering']),
  instance_id: z.string(),
  app_version: z.string(),
  protocol_version: z.number().int(),
  data_generation: z.string(),
  uptime_seconds: z.number().nonnegative(),
  bind_address: z.string(),
  port: z.number().int(),
  sqlite_wal: z.boolean(),
  schema_version: z.number().int(),
  event_cursor: z.number().int().nonnegative(),
  connected_ws_clients: z.number().int().nonnegative(),
  data_dir: z.string(),
});
export type ServiceHealth = z.infer<typeof ServiceHealthSchema>;

export const SessionInfoSchema = z.object({
  client_id: z.string(),
  kind: ClientKindSchema,
  scopes: z.array(z.string()),
  health: ServiceHealthSchema,
});
export type SessionInfo = z.infer<typeof SessionInfoSchema>;

export const LogEntrySchema = z.object({
  id: z.string(),
  timestamp: z.string(),
  level: z.enum(['debug', 'info', 'warn', 'error']),
  component: z.string(),
  message: z.string(),
  request_id: z.string().optional(),
  meta: z.record(z.unknown()).optional(),
});
export type LogEntry = z.infer<typeof LogEntrySchema>;

// ===== V0.2 Usage Intelligence Contracts =====

export const ProviderIdSchema = z.enum([
  'openai',
  'anthropic',
  'google',
  'deepseek',
  'openrouter',
  'cursor',
  'openai-compatible',
]);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

export const CapabilityStateSchema = z.enum(['available', 'needs_auth', 'unsupported', 'unknown']);
export type CapabilityState = z.infer<typeof CapabilityStateSchema>;

export const ConnectionCapabilitiesSchema = z.object({
  usage: CapabilityStateSchema,
  cost: CapabilityStateSchema,
  quota: CapabilityStateSchema,
  models: CapabilityStateSchema,
});
export type ConnectionCapabilities = z.infer<typeof ConnectionCapabilitiesSchema>;

export const ConnectionRecordSchema = z.object({
  id: z.string(),
  provider: ProviderIdSchema,
  source: z.string(),
  account_id: z.string(),
  account_label: z.string(),
  endpoint_url: z.string().nullable(),
  status: z.enum(['connected', 'needs_auth', 'degraded', 'disconnected']),
  capabilities: ConnectionCapabilitiesSchema,
  has_secret: z.boolean(),
  last_sync_at: z.string().nullable(),
  last_error: z.string().nullable(),
  created_at: z.string(),
});
export type ConnectionRecord = z.infer<typeof ConnectionRecordSchema>;

export const CreateConnectionInputSchema = z.object({
  provider: ProviderIdSchema,
  source: z.string().min(1).max(60),
  account_label: z.string().min(1).max(80),
  endpoint_url: z.string().url().nullable().optional(),
  api_key: z.string().max(500).nullable().optional(),
  local_path: z.string().max(400).nullable().optional(),
});
export type CreateConnectionInput = z.infer<typeof CreateConnectionInputSchema>;

export const TokenSemanticsSchema = z.object({
  cache: z.enum(['included_in_input', 'separate', 'unknown']).default('unknown'),
  reasoning: z.enum(['included_in_output', 'separate', 'unknown']).default('unknown'),
});
export type TokenSemantics = z.infer<typeof TokenSemanticsSchema>;

export const UsageFactInputSchema = z.object({
  provider: z.string().min(1),
  source: z.string().min(1),
  source_kind: z.string().default('api_response'),
  connection_id: z.string().min(1),
  account_id: z.string().min(1),
  workspace_id: z.string().nullable().optional(),
  run_id: z.string().nullable().optional(),
  model: z.string().min(1),
  source_record_id: z.string().min(1),
  granularity: z.enum(['request', 'hourly', 'daily', 'period']).default('request'),
  timestamp: z.string().min(1),
  observed_at: z.string().optional(),
  input_tokens: z.number().int().nonnegative().nullable(),
  output_tokens: z.number().int().nonnegative().nullable(),
  cache_tokens: z.number().int().nonnegative().nullable().default(null),
  reasoning_tokens: z.number().int().nonnegative().nullable().default(null),
  token_semantics: TokenSemanticsSchema.default({ cache: 'unknown', reasoning: 'unknown' }),
  cost: z.string().nullable().optional(),
  currency: z.string().nullable().optional(),
  measurement: MeasurementSchema.default('reported'),
  coverage: CoverageSchema.default('partial'),
  parser_version: z.string().default('1.0.0'),
});
export type UsageFactInput = z.infer<typeof UsageFactInputSchema>;

export const ChargeTypeSchema = z.enum(['api_actual', 'subscription', 'refund', 'adjustment']);
export type ChargeType = z.infer<typeof ChargeTypeSchema>;

export const ChargeRecordSchema = z.object({
  id: z.string(),
  account_id: z.string(),
  provider: z.string(),
  charge_type: ChargeTypeSchema,
  amount: z.string(),
  currency: z.string(),
  booked_at: z.string(),
  period_start: z.string().nullable(),
  period_end: z.string().nullable(),
  source_record_id: z.string(),
  measurement: MeasurementSchema,
  note: z.string().nullable(),
  created_at: z.string(),
});
export type ChargeRecord = z.infer<typeof ChargeRecordSchema>;

export const CreateChargeInputSchema = z.object({
  account_id: z.string().min(1).default('acct_manual'),
  provider: z.string().min(1),
  charge_type: ChargeTypeSchema,
  amount: z.string().regex(/^-?\d+(\.\d{1,6})?$/, 'Must be a valid decimal string'),
  currency: z.string().min(3).max(6).default('USD'),
  booked_at: z.string().optional(),
  period_start: z.string().nullable().optional(),
  period_end: z.string().nullable().optional(),
  source_record_id: z.string().optional(),
  measurement: MeasurementSchema.default('manual'),
  note: z.string().max(240).nullable().optional(),
});
export type CreateChargeInput = z.infer<typeof CreateChargeInputSchema>;

export const QuotaWindowTypeSchema = z.enum(['fixed', 'rolling', 'unknown']);
export type QuotaWindowType = z.infer<typeof QuotaWindowTypeSchema>;

export const QuotaSnapshotRecordSchema = z.object({
  id: z.string(),
  account_id: z.string(),
  provider: z.string(),
  quota_scope: z.string(),
  window_id: z.string(),
  window_type: QuotaWindowTypeSchema,
  unit: z.string(),
  limit_value: z.number().nonnegative().nullable(),
  used_value: z.number().nonnegative().nullable(),
  remaining_value: z.number().nonnegative().nullable(),
  remaining_is_computed: z.boolean(),
  percent_used: z.number().min(0).max(100).nullable(),
  reset_at: z.string().nullable(),
  observed_at: z.string(),
  measurement: MeasurementSchema,
  source_label: z.string(),
  burn_rate_per_hour: z.number().nullable(),
  predicted_exhaust_at: z.string().nullable(),
  stale: z.boolean(),
});
export type QuotaSnapshotRecord = z.infer<typeof QuotaSnapshotRecordSchema>;

// Explicit hosts only. Never attribute an arbitrary page to a default provider.
export const BrowserObservationSchema = z.object({
  page_url: z.string().url().max(2048),
  quota_scope: z.string().trim().min(1).max(100).optional(),
  percent_used: z.number().min(0).max(100),
}).strict().transform((input, ctx) => {
  const url = new URL(input.page_url);
  const sources = new Map([
    ['chatgpt.com', 'openai'], ['platform.openai.com', 'openai'], ['claude.ai', 'anthropic'],
    ['gemini.google.com', 'google'], ['cursor.com', 'cursor'], ['www.cursor.com', 'cursor'],
    ['platform.deepseek.com', 'deepseek'],
  ]);
  const provider = sources.get(url.hostname);
  if (!provider || url.protocol !== 'https:' || url.port || url.username || url.password) {
    ctx.addIssue({ code: 'custom', message: 'Unsupported observation source' });
    return z.NEVER;
  }
  return { provider, host: url.hostname, quota_scope: input.quota_scope, percent_used: input.percent_used };
});

export const CreateQuotaSnapshotInputSchema = z.object({
  account_id: z.string().min(1).default('acct_manual'),
  provider: z.string().min(1),
  quota_scope: z.string().min(1),
  window_id: z.string().min(1),
  window_type: QuotaWindowTypeSchema.default('fixed'),
  unit: z.string().min(1).default('requests'),
  limit_value: z.number().nonnegative().nullable().optional(),
  used_value: z.number().nonnegative().nullable().optional(),
  remaining_value: z.number().nonnegative().nullable().optional(),
  percent_used: z.number().min(0).max(100).nullable().optional(),
  reset_at: z.string().nullable().optional(),
  observed_at: z.string().optional(),
  measurement: MeasurementSchema.default('observed'),
  source_label: z.string().min(1).default('用户观测登记'),
});
export type CreateQuotaSnapshotInput = z.infer<typeof CreateQuotaSnapshotInputSchema>;

export const PriceVersionSchema = z.object({
  id: z.string(),
  provider: z.string(),
  model: z.string(),
  currency: z.string(),
  input_per_1m: z.number().nonnegative(),
  output_per_1m: z.number().nonnegative(),
  cache_read_per_1m: z.number().nonnegative().nullable(),
  effective_from: z.string(),
  source_label: z.string(),
});
export type PriceVersion = z.infer<typeof PriceVersionSchema>;

export const CurrencyCostSummarySchema = z.object({
  currency: z.string(),
  confirmed_total: z.string(),
  api_actual: z.string(),
  subscription_actual: z.string(),
  refunds_and_adjustments: z.string(),
  estimated_api_cost: z.string().nullable(),
  measurement_note: z.string(),
});
export type CurrencyCostSummary = z.infer<typeof CurrencyCostSummarySchema>;

export const UsageSummarySchema = z.object({
  generated_at: z.string(),
  time_range: TimeRangeSchema,
  timezone: z.string(),
  totals: z.object({
    request_count: z.number().int().nonnegative(),
    total_tokens: z.number().int().nonnegative().nullable(),
    input_tokens: z.number().int().nonnegative(),
    output_tokens: z.number().int().nonnegative(),
    cache_tokens: z.number().int().nonnegative(),
    reasoning_tokens: z.number().int().nonnegative().nullable(),
    measurement: MeasurementSchema,
    coverage: CoverageSchema,
  }),
  by_provider: z.array(
    z.object({
      provider: z.string(),
      request_count: z.number().int().nonnegative(),
      total_tokens: z.number().int().nonnegative(),
      input_tokens: z.number().int().nonnegative(),
      output_tokens: z.number().int().nonnegative(),
      cache_tokens: z.number().int().nonnegative(),
      estimated_cost_usd: z.string().nullable(),
      measurement: MeasurementSchema,
    }),
  ),
  by_model: z.array(
    z.object({
      provider: z.string(),
      model: z.string(),
      request_count: z.number().int().nonnegative(),
      total_tokens: z.number().int().nonnegative(),
      input_tokens: z.number().int().nonnegative(),
      output_tokens: z.number().int().nonnegative(),
      cache_tokens: z.number().int().nonnegative(),
      estimated_cost_usd: z.string().nullable(),
      measurement: MeasurementSchema,
    }),
  ),
  daily_trend: z.array(
    z.object({
      date: z.string(),
      total_tokens: z.number().int().nonnegative(),
      input_tokens: z.number().int().nonnegative(),
      output_tokens: z.number().int().nonnegative(),
      cache_tokens: z.number().int().nonnegative(),
      request_count: z.number().int().nonnegative(),
    }),
  ),
  costs_by_currency: z.array(CurrencyCostSummarySchema),
  quotas: z.array(QuotaSnapshotRecordSchema),
});
export type UsageSummary = z.infer<typeof UsageSummarySchema>;

export const OverviewSnapshotSchema = z.object({
  generated_at: z.string(),
  time_range: TimeRangeSchema,
  timezone: z.string(),
  event_cursor: z.number().int().nonnegative(),
  data_generation: z.string(),
  service: ServiceHealthSchema,
  connections: z.object({
    total: z.number().int().nonnegative(),
    connected: z.number().int().nonnegative(),
    degraded: z.number().int().nonnegative(),
    items: z.array(
      z.object({
        id: z.string(),
        provider: z.string(),
        source: z.string(),
        account_label: z.string(),
        status: z.enum(['connected', 'needs_auth', 'degraded', 'disconnected']),
        last_sync_at: z.string().nullable(),
      }),
    ),
  }),
  metrics: z.object({
    today_tokens: MetricValueSchema,
    today_api_cost: MetricValueSchema,
    monthly_subscription_cost: MetricValueSchema,
    active_agents: MetricValueSchema,
    completed_tasks_today: MetricValueSchema,
  }),
  daily_trend: z.array(
    z.object({
      date: z.string(),
      total_tokens: z.number().int().nonnegative(),
      request_count: z.number().int().nonnegative(),
    }),
  ),
  recent_events: z.array(EventEnvelopeSchema),
  alerts: z.array(
    z.object({
      id: z.string(),
      severity: z.enum(['info', 'warning', 'error']),
      title: z.string(),
      description: z.string(),
      created_at: z.string(),
    }),
  ),
  modules: z.array(ModuleStatusSummarySchema),
});
export type OverviewSnapshot = z.infer<typeof OverviewSnapshotSchema>;

// ===== V0.3 Agent Management Contracts =====

export const AgentDriverTypeSchema = z.enum([
  'claude-code',
  'codex',
  'gemini-cli',
  'custom-cli',
]);
export type AgentDriverType = z.infer<typeof AgentDriverTypeSchema>;

export const AgentStatusSchema = z.enum(['ready', 'missing_binary', 'running', 'error']);
export type AgentStatus = z.infer<typeof AgentStatusSchema>;

export const AgentCapabilitiesSchema = z.object({
  can_execute: z.boolean(),
  can_cancel: z.boolean(),
  can_pause: z.boolean(),
  supports_stdin_prompt: z.boolean(),
});
export type AgentCapabilities = z.infer<typeof AgentCapabilitiesSchema>;

export const AgentRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  driver_type: AgentDriverTypeSchema,
  executable: z.string(),
  resolved_path: z.string().nullable(),
  args_template: z.array(z.string()),
  version: z.string().nullable(),
  working_dir: z.string(),
  status: AgentStatusSchema,
  capabilities: AgentCapabilitiesSchema,
  require_approval: z.boolean(),
  last_probed_at: z.string().nullable(),
  last_error: z.string().nullable(),
  created_at: z.string(),
});
export type AgentRecord = z.infer<typeof AgentRecordSchema>;

export const CreateAgentInputSchema = z.object({
  name: z.string().min(1).max(80),
  driver_type: AgentDriverTypeSchema,
  executable: z.string().min(1).max(400),
  args_template: z.array(z.string()).default([]),
  working_dir: z.string().min(1).max(400),
  require_approval: z.boolean().default(true),
});
export type CreateAgentInput = z.infer<typeof CreateAgentInputSchema>;

export const TaskPrioritySchema = z.enum(['low', 'normal', 'high', 'critical']);
export type TaskPriority = z.infer<typeof TaskPrioritySchema>;

export const TaskStatusSchema = z.enum([
  'draft',
  'queued',
  'blocked',
  'awaiting_approval',
  'running',
  'succeeded',
  'failed',
  'cancelled',
  'reconciling',
]);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const TaskRecordSchema = z.object({
  id: z.string(),
  revision: z.number().int().positive(),
  title: z.string(),
  goal: z.string(),
  agent_id: z.string(),
  working_dir: z.string(),
  priority: TaskPrioritySchema,
  status: TaskStatusSchema,
  require_approval: z.boolean(),
  depends_on: z.array(z.string()),
  blocked_reason: z.string().nullable(),
  latest_run_id: z.string().nullable(),
  workspace_id: z.string().nullable().optional(),
  context_manifest_id: z.string().nullable().optional(),
  operation_digest: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type TaskRecord = z.infer<typeof TaskRecordSchema>;

export const CreateTaskInputSchema = z.object({
  title: z.string().min(1).max(140),
  goal: z.string().min(1).max(8000),
  agent_id: z.string().min(1),
  working_dir: z.string().max(400).optional(),
  priority: TaskPrioritySchema.default('normal'),
  require_approval: z.boolean().optional(),
  depends_on: z.array(z.string()).default([]),
  workspace_id: z.string().nullable().optional(),
  context_manifest_id: z.string().nullable().optional(),
  auto_queue: z.boolean().default(true),
});
export type CreateTaskInput = z.infer<typeof CreateTaskInputSchema>;

export const UpdateTaskInputSchema = z.object({
  title: z.string().min(1).max(140).optional(),
  goal: z.string().min(1).max(8000).optional(),
  working_dir: z.string().min(1).max(400).optional(),
  priority: TaskPrioritySchema.optional(),
});
export type UpdateTaskInput = z.infer<typeof UpdateTaskInputSchema>;

export const CreatePipelineInputSchema = z.object({
  project_goal: z.string().min(1).max(4000),
  working_dir: z.string().max(400).optional(),
  stages: z
    .array(
      z.object({
        title: z.string().min(1).max(120),
        role_prompt: z.string().min(1).max(4000),
        agent_id: z.string().min(1),
        require_approval: z.boolean().default(true),
      }),
    )
    .min(2)
    .max(6),
});
export type CreatePipelineInput = z.infer<typeof CreatePipelineInputSchema>;

export const RunStatusSchema = z.enum([
  'queued',
  'awaiting_approval',
  'starting',
  'running',
  'paused',
  'cancelling',
  'succeeded',
  'failed',
  'cancelled',
  'reconciling',
]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const RunRecordSchema = z.object({
  id: z.string(),
  task_id: z.string(),
  task_revision: z.number().int().positive(),
  attempt: z.number().int().positive(),
  agent_id: z.string(),
  agent_name: z.string(),
  status: RunStatusSchema,
  pid: z.number().int().nullable(),
  operation_digest: z.string(),
  handoff_context: z.string().nullable(),
  exit_code: z.number().int().nullable(),
  error_message: z.string().nullable(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  created_at: z.string(),
});
export type RunRecord = z.infer<typeof RunRecordSchema>;

export const RunLogChunkSchema = z.object({
  offset: z.number().int().positive(),
  run_id: z.string(),
  stream: z.enum(['stdout', 'stderr', 'system']),
  content: z.string(),
  occurred_at: z.string(),
});
export type RunLogChunk = z.infer<typeof RunLogChunkSchema>;

export const ArtifactRecordSchema = z.object({
  id: z.string(),
  task_id: z.string(),
  run_id: z.string(),
  name: z.string(),
  media_type: z.string(),
  content: z.string(),
  sha256: z.string(),
  created_at: z.string(),
});
export type ArtifactRecord = z.infer<typeof ArtifactRecordSchema>;

export const ApprovalRecordSchema = z.object({
  id: z.string(),
  task_id: z.string(),
  task_revision: z.number().int().positive(),
  agent_id: z.string(),
  operation_digest: z.string(),
  summary: z.string(),
  working_dir: z.string(),
  status: z.enum(['pending', 'approved', 'rejected', 'invalidated']),
  decided_at: z.string().nullable(),
  created_at: z.string(),
});
export type ApprovalRecord = z.infer<typeof ApprovalRecordSchema>;

// ===== V0.4 Model Center & Prompt Center Contracts =====

export const ModelCategorySchema = z.enum([
  'flagship',
  'reasoning',
  'coding',
  'fast',
  'multimodal',
]);
export type ModelCategory = z.infer<typeof ModelCategorySchema>;

export const ModelTaskScenarioSchema = z.enum([
  'coding',
  'architecture',
  'reasoning',
  'research',
  'writing',
  'fast_qa',
  'multimodal',
]);
export type ModelTaskScenario = z.infer<typeof ModelTaskScenarioSchema>;

export const ModelCatalogRecordSchema = z.object({
  id: z.string(),
  provider: z.string(),
  model_id: z.string(),
  display_name: z.string(),
  category: ModelCategorySchema,
  context_window: z.number().int().positive(),
  max_output_tokens: z.number().int().positive(),
  supports_vision: z.boolean(),
  supports_tools: z.boolean(),
  supports_reasoning: z.boolean(),
  input_per_1m: z.number().nonnegative(),
  output_per_1m: z.number().nonnegative(),
  cache_read_per_1m: z.number().nonnegative().nullable(),
  currency: z.string(),
  recommended_scenarios: z.array(ModelTaskScenarioSchema),
  is_custom: z.boolean(),
  notes: z.string().nullable(),
  historical_requests: z.number().int().nonnegative(),
  historical_tokens: z.number().int().nonnegative(),
  provider_connected: z.boolean(),
  updated_at: z.string(),
});
export type ModelCatalogRecord = z.infer<typeof ModelCatalogRecordSchema>;

export const UpsertModelInputSchema = z.object({
  id: z.string().optional(),
  provider: z.string().min(1).max(50),
  model_id: z.string().min(1).max(120),
  display_name: z.string().min(1).max(120),
  category: ModelCategorySchema.default('flagship'),
  context_window: z.number().int().positive().default(128000),
  max_output_tokens: z.number().int().positive().default(16384),
  supports_vision: z.boolean().default(false),
  supports_tools: z.boolean().default(true),
  supports_reasoning: z.boolean().default(false),
  input_per_1m: z.number().nonnegative(),
  output_per_1m: z.number().nonnegative(),
  cache_read_per_1m: z.number().nonnegative().nullable().default(null),
  currency: z.string().default('USD'),
  recommended_scenarios: z.array(ModelTaskScenarioSchema).default(['coding']),
  notes: z.string().max(400).nullable().optional(),
});
export type UpsertModelInput = z.infer<typeof UpsertModelInputSchema>;

export const PromptCategorySchema = z.enum([
  'coding',
  'research',
  'learning',
  'analysis',
  'writing',
  'custom',
]);
export type PromptCategory = z.infer<typeof PromptCategorySchema>;

export const PromptVersionRecordSchema = z.object({
  id: z.string(),
  prompt_id: z.string(),
  version: z.number().int().positive(),
  content: z.string(),
  variables: z.array(z.string()),
  change_note: z.string().nullable(),
  created_at: z.string(),
});
export type PromptVersionRecord = z.infer<typeof PromptVersionRecordSchema>;

export const PromptRecordSchema = z.object({
  id: z.string(),
  title: z.string(),
  category: PromptCategorySchema,
  tags: z.array(z.string()),
  shortcut: z.string().nullable(),
  is_favorite: z.boolean(),
  shared_with_extension: z.boolean(),
  target_model_family: z.enum(['general', 'claude', 'gpt', 'gemini', 'reasoning']),
  latest_version: z.number().int().positive(),
  content: z.string(),
  variables: z.array(z.string()),
  usage_count: z.number().int().nonnegative(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type PromptRecord = z.infer<typeof PromptRecordSchema>;

export const CreatePromptInputSchema = z.object({
  title: z.string().min(1).max(140),
  category: PromptCategorySchema.default('coding'),
  tags: z.array(z.string()).default([]),
  shortcut: z.string().max(40).nullable().optional(),
  is_favorite: z.boolean().default(false),
  shared_with_extension: z.boolean().default(true),
  target_model_family: z.enum(['general', 'claude', 'gpt', 'gemini', 'reasoning']).default('general'),
  content: z.string().min(1).max(20000),
  change_note: z.string().max(200).nullable().optional(),
});
export type CreatePromptInput = z.infer<typeof CreatePromptInputSchema>;

export const UpdatePromptInputSchema = z.object({
  title: z.string().min(1).max(140).optional(),
  category: PromptCategorySchema.optional(),
  tags: z.array(z.string()).optional(),
  shortcut: z.string().max(40).nullable().optional(),
  is_favorite: z.boolean().optional(),
  shared_with_extension: z.boolean().optional(),
  target_model_family: z.enum(['general', 'claude', 'gpt', 'gemini', 'reasoning']).optional(),
  content: z.string().min(1).max(20000).optional(),
  change_note: z.string().max(200).nullable().optional(),
});
export type UpdatePromptInput = z.infer<typeof UpdatePromptInputSchema>;

// ===== V0.4.2 Telemetry Dashboard (3-Company Separation & Heatmap/Donuts) =====

export interface CompanyTelemetrySummary {
  id: 'openai' | 'google' | 'anthropic' | 'deepseek';
  name: string;
  subtitle: string;
  connected: boolean;
  requests: number;
  total_tokens: number;
  input_tokens: number;
  output_tokens: number;
  cache_tokens: number;
  cache_hit_percent: number;
  estimated_cost_usd: number;
  quota_5h_percent: number | null;
  quota_weekly_percent: number | null;
  reset_at: string | null;
  top_models: string[];
}

export interface TelemetryDashboardData {
  generated_at: string;
  range: TimeRange;
  provider_filter: string;
  window_start: string;
  window_end: string;
  reset_banner: string;
  companies: CompanyTelemetrySummary[];
  requests_card: {
    total: number;
    succeeded: number;
    failed: number;
    series: number[];
  };
  tokens_card: {
    total: number;
    input_display: number;
    output_display: number;
    cache_display: number;
    cache_hit_percent: number;
    series: number[];
  };
  cost_card: {
    total_usd: number;
    avg_per_request_usd: number;
    confirmed_actual_usd: number;
    series: number[];
  };
  heatmap: {
    rows: number;
    cols: number;
    cells: Array<{
      row: number;
      col: number;
      tokens: number;
      requests: number;
      cost_usd: number;
      label: string;
    }>;
    x_labels: string[];
  };
  model_health: Array<{
    model: string;
    provider: string;
    requests: number;
    success_rate: number;
    slots: Array<'idle' | 'ok' | 'error'>;
  }>;
  distributions: Array<{
    model: string;
    provider: string;
    tokens: number;
    token_percent: number;
    cost_usd: number;
    cost_percent: number;
  }>;
}

// ===== V0.5 Workspaces, Context Manifests, Automations & Notifications =====

export const STANDARD_WORKSPACE_DOCS = [
  'PROJECT.md',
  'ARCHITECTURE.md',
  'TASKS.md',
  'CHANGELOG.md',
  'DECISIONS.md',
  'AGENTS.md',
  'HANDOFF.md',
  'README.md',
] as const;

export const WorkspaceDocRecordSchema = z.object({
  id: z.string(),
  workspace_id: z.string(),
  doc_name: z.string(),
  relative_path: z.string(),
  exists_on_disk: z.boolean(),
  size_bytes: z.number().int().nonnegative(),
  sha256: z.string().nullable(),
  content: z.string().nullable(),
  last_modified_at: z.string().nullable(),
  indexed_at: z.string(),
});
export type WorkspaceDocRecord = z.infer<typeof WorkspaceDocRecordSchema>;

export const WorkspaceFileEntrySchema = z.object({
  name: z.string(),
  kind: z.enum(['file', 'directory']),
  size_bytes: z.number().int().nonnegative().nullable(),
});
export type WorkspaceFileEntry = z.infer<typeof WorkspaceFileEntrySchema>;

export const WorkspaceProgressSummarySchema = z.object({
  completed_items: z.number().int().nonnegative(),
  pending_items: z.number().int().nonnegative(),
  percent: z.number().min(0).max(100),
});
export type WorkspaceProgressSummary = z.infer<typeof WorkspaceProgressSummarySchema>;

export const WorkspaceRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  root_path: z.string(),
  description: z.string().nullable(),
  tech_stack: z.array(z.string()),
  git_branch: z.string().nullable(),
  progress: WorkspaceProgressSummarySchema,
  doc_count: z.number().int().nonnegative(),
  latest_manifest_version: z.number().int().nonnegative(),
  last_indexed_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type WorkspaceRecord = z.infer<typeof WorkspaceRecordSchema>;

export const CreateWorkspaceInputSchema = z.object({
  name: z.string().min(1).max(100),
  root_path: z.string().min(1).max(400),
  description: z.string().max(400).nullable().optional(),
  scaffold_missing_docs: z.boolean().default(false),
});
export type CreateWorkspaceInput = z.infer<typeof CreateWorkspaceInputSchema>;

export const ContextManifestRecordSchema = z.object({
  id: z.string(),
  workspace_id: z.string(),
  version: z.number().int().positive(),
  included_docs: z.array(z.string()),
  bundle_content: z.string(),
  sha256: z.string(),
  token_estimate: z.number().int().nonnegative(),
  authorized_agents: z.array(z.string()),
  created_at: z.string(),
});
export type ContextManifestRecord = z.infer<typeof ContextManifestRecordSchema>;

export const CreateContextManifestInputSchema = z.object({
  included_docs: z.array(z.string().min(1)).min(1),
  authorized_agents: z.array(z.string()).default(['*']),
  custom_instruction: z.string().max(2000).optional(),
});
export type CreateContextManifestInput = z.infer<typeof CreateContextManifestInputSchema>;

export const AutomationTriggerKindSchema = z.enum([
  'schedule_daily',
  'schedule_interval',
  'quota_threshold',
  'agent_run_completed',
  'agent_run_failed',
  'workspace_progress',
]);
export type AutomationTriggerKind = z.infer<typeof AutomationTriggerKindSchema>;

export const AutomationActionKindSchema = z.enum([
  'generate_usage_report',
  'create_quota_alert',
  'summarize_run_result',
  'snapshot_workspace_progress',
  'dispatch_agent_task',
]);
export type AutomationActionKind = z.infer<typeof AutomationActionKindSchema>;

export const CatchUpPolicySchema = z.enum(['run_once', 'skip']);
export type CatchUpPolicy = z.infer<typeof CatchUpPolicySchema>;

export const AutomationRunStatusSchema = z.enum([
  'idle',
  'succeeded',
  'skipped_dedup',
  'awaiting_approval',
  'failed',
]);
export type AutomationRunStatus = z.infer<typeof AutomationRunStatusSchema>;

export const AutomationRuleRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  enabled: z.boolean(),
  trigger_kind: AutomationTriggerKindSchema,
  trigger_config: z.record(z.unknown()),
  action_kind: AutomationActionKindSchema,
  action_config: z.record(z.unknown()),
  require_approval: z.boolean(),
  catch_up_policy: CatchUpPolicySchema,
  cooldown_minutes: z.number().int().nonnegative(),
  last_run_at: z.string().nullable(),
  next_run_at: z.string().nullable(),
  last_status: AutomationRunStatusSchema,
  created_at: z.string(),
  updated_at: z.string(),
});
export type AutomationRuleRecord = z.infer<typeof AutomationRuleRecordSchema>;

export const CreateAutomationRuleInputSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(400).nullable().optional(),
  enabled: z.boolean().default(true),
  trigger_kind: AutomationTriggerKindSchema,
  trigger_config: z.record(z.unknown()).default({}),
  action_kind: AutomationActionKindSchema,
  action_config: z.record(z.unknown()).default({}),
  require_approval: z.boolean().default(false),
  catch_up_policy: CatchUpPolicySchema.default('run_once'),
  cooldown_minutes: z.number().int().min(0).max(10080).default(60),
});
export type CreateAutomationRuleInput = z.infer<typeof CreateAutomationRuleInputSchema>;

export const UpdateAutomationRuleInputSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(400).nullable().optional(),
  enabled: z.boolean().optional(),
  trigger_config: z.record(z.unknown()).optional(),
  action_config: z.record(z.unknown()).optional(),
  require_approval: z.boolean().optional(),
  catch_up_policy: CatchUpPolicySchema.optional(),
  cooldown_minutes: z.number().int().min(0).max(10080).optional(),
});
export type UpdateAutomationRuleInput = z.infer<typeof UpdateAutomationRuleInputSchema>;

export const AutomationRunRecordSchema = z.object({
  id: z.string(),
  rule_id: z.string(),
  rule_name: z.string(),
  trigger_source: z.enum(['schedule', 'catch_up', 'event', 'manual']),
  dedup_key: z.string(),
  status: z.enum(['succeeded', 'skipped_dedup', 'awaiting_approval', 'failed']),
  summary: z.string(),
  report_markdown: z.string().nullable(),
  related_task_id: z.string().nullable(),
  started_at: z.string(),
  finished_at: z.string(),
});
export type AutomationRunRecord = z.infer<typeof AutomationRunRecordSchema>;

export const NotificationRecordSchema = z.object({
  id: z.string(),
  severity: z.enum(['info', 'success', 'warning', 'error']),
  category: z.enum(['quota', 'report', 'agent', 'workspace', 'system']),
  title: z.string(),
  body: z.string(),
  report_markdown: z.string().nullable(),
  is_read: z.boolean(),
  source_rule_id: z.string().nullable(),
  created_at: z.string(),
});
export type NotificationRecord = z.infer<typeof NotificationRecordSchema>;

export const MODULE_STATUS_MATRIX: ModuleStatusSummary[] = [
  {
    id: 'overview',
    status: 'implemented',
    target_version: 'V0.1',
    note: '全局状态总览、三大公司独立遥测、紫色热力图与双环形分布图、实时事件流已上线。',
  },
  {
    id: 'usage',
    status: 'implemented',
    target_version: 'V0.2',
    note: '免 API Key 本机账号自动同步、Token/费用分离核算、5h/周额度监控与导入已实现。',
  },
  {
    id: 'agents',
    status: 'implemented',
    target_version: 'V0.3',
    note: '本机 CLI 智能体探测与注册、DAG 任务协作、操作摘要审批边界、实时日志监控与崩溃核查已实现。',
  },
  {
    id: 'models',
    status: 'implemented',
    target_version: 'V0.4',
    note: '新一代模型目录与本机新模型自动发现、价格版本联动、多模型横向对比及透明场景推荐已实现。',
  },
  {
    id: 'prompts',
    status: 'implemented',
    target_version: 'V0.4',
    note: '五大场景提示词模板、只追加版本历史、变量渲染、本地规则优化与扩展快捷共享已实现。',
  },
  {
    id: 'automations',
    status: 'implemented',
    target_version: 'V0.5',
    note: '定时每日使用报告、额度阈值去重预警、Agent 终态通知、休眠恢复策略与审批保护已实现。',
  },
  {
    id: 'workspaces',
    status: 'implemented',
    target_version: 'V0.5',
    note: '受控项目文档只读索引、进度解析、无损关联解除与多 Agent 版本化上下文清单共享已实现。',
  },
  {
    id: 'settings',
    status: 'implemented',
    target_version: 'V1.0',
    note: '主题与语言、服务诊断、配对撤销、在线备份、配置恢复与受控清理已实现。',
  },
];

// V1 configuration snapshots carry only portable fields. Keep import validation
// strict even where normal in-app creation accepts defaults or opaque maps.
const portableId = z.string().regex(/^[a-zA-Z0-9_.-]{1,120}$/);
const portableSettings = SettingsSchema.omit({ version: true, updated_at: true }).extend({
  timezone: z.string().min(1).max(100).refine((timeZone) => {
    try { new Intl.DateTimeFormat('en', { timeZone }); return true; } catch { return false; }
  }),
  dashboard_cards: z.array(DashboardCardConfigSchema.extend({ id: portableId }).strict()).max(100),
}).strict();
const portableModel = UpsertModelInputSchema.extend({
  id: portableId,
  notes: z.string().max(400).nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  context_window: z.number().int().positive().safe(),
  max_output_tokens: z.number().int().positive().safe(),
  input_per_1m: z.number().nonnegative().finite(),
  output_per_1m: z.number().nonnegative().finite(),
  cache_read_per_1m: z.number().nonnegative().finite().nullable(),
}).strict();
const portablePrompt = CreatePromptInputSchema.omit({ change_note: true }).extend({
  id: portableId,
  shared_with_extension: z.boolean(),
  shortcut: z.string().max(40).nullable(),
}).strict();
const portableRule = CreateAutomationRuleInputSchema.extend({
  id: portableId,
  enabled: z.boolean(),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(400).nullable(),
  trigger_config: z.object({
    daily_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    interval_minutes: z.number().int().min(1).max(525600).optional(),
    threshold_percent: z.number().min(0).max(100).optional(),
    provider: z.string().max(50).optional(),
  }).strict(),
  action_config: z.object({
    range: TimeRangeSchema.optional(),
    agent_id: z.string().max(120).optional(),
    goal: z.string().max(20000).optional(),
  }).strict(),
}).strict();

// Projection is used only for trusted local records and the known V0.5 shape.
// Never strip unrecognized fields from a V1 input before validating it.
export function portableConfiguration(settings: Settings, models: UpsertModelInput[], prompts: PromptRecord[], rules: AutomationRuleRecord[]) {
  const { version, updated_at, ...preferences } = settings;
  return {
    settings: preferences,
    models_catalog: models,
    prompts: prompts.map(({ latest_version, variables, usage_count, created_at, updated_at, ...prompt }) => prompt),
    automation_rules: rules.map(({ last_run_at, next_run_at, last_status, created_at, updated_at, ...rule }) => rule),
  };
}

export const credentialPattern = /(?:\b(?:sk-|rk-|nx_(?:desktop_|extension_)?|gh[pousr]_|github_pat_|AIza|AKIA|xox[baprs]-)[\w.-]{5,}|\bBearer\s+\S+|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:api[_ -]?key|(?:access[_ -]?|refresh[_ -]?)?token|(?:client[_ -]?)?secret|password|authorization|cookie|密钥|密码)["']?\s*[:=]\s*["']?(?!\{\{)\S+)/i;
function containsCredential(value: unknown): boolean {
  if (typeof value === 'string') return credentialPattern.test(value) || value.includes('\0');
  return !!value && typeof value === 'object' && Object.values(value).some(containsCredential);
}

export const ConfigurationSchema = z.object({
  format_version: z.literal(1),
  app_version: z.string().regex(/^1\.\d+\.\d+$/),
  schema_version: z.literal(7),
  exported_at: z.string().datetime(),
  settings: portableSettings,
  models_catalog: z.array(portableModel).max(2000),
  prompts: z.array(portablePrompt).max(5000),
  automation_rules: z.array(portableRule).max(1000),
}).strict().refine((data) => !containsCredential(data), 'Credentials are not portable');
export type Configuration = z.infer<typeof ConfigurationSchema>;

const legacyConfiguration = z.object({
  app_version: z.literal('0.5.0'),
  schema_version: z.literal(7),
  exported_at: z.string().datetime(),
  settings: SettingsSchema.strict(),
  prompts: z.array(PromptRecordSchema.strict()),
  automation_rules: z.array(AutomationRuleRecordSchema.strict()),
  connections: z.array(z.unknown()),
  workspaces: z.array(z.unknown()),
  clients: z.array(z.unknown()),
  recent_events: z.array(z.unknown()),
}).strict().transform((data) => ({
  format_version: 1, app_version: APP_VERSION, schema_version: data.schema_version, exported_at: data.exported_at,
  ...portableConfiguration(data.settings, [], data.prompts, data.automation_rules),
})).pipe(ConfigurationSchema);
export const ImportConfigurationSchema = z.union([ConfigurationSchema, legacyConfiguration]);
export const CleanupInputSchema = z.object({ confirm: z.literal(true) }).strict();
export interface ImportSummary {
  settings_changed: boolean;
  models_changed: number;
  prompts_changed: number;
  rules_changed: number;
}
export interface CleanupSummary {
  read_notifications_deleted: number;
  run_logs_deleted: number;
  cutoff: string;
}
