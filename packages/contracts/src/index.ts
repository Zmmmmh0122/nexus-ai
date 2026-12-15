import { z } from 'zod';

export const PROTOCOL_VERSION = 1 as const;
export const APP_VERSION = '0.2.0' as const;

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

export const TimeRangeSchema = z.enum(['24h', '7d', '30d']);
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
  'connection.changed',
  'collection.completed',
  'usage.changed',
  'quota.changed',
  'agent.status_changed',
  'task.changed',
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
  kind: ClientKindSchema.default('extension'),
  name: z.string().min(1).max(80),
  browser: z.string().max(40).nullable().optional(),
  extension_origin: z.string().max(200).nullable().optional(),
  requested_scopes: z.array(z.string()).default(['prompts.read', 'observations.submit', 'overview.read']),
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

export const DEFAULT_DASHBOARD_CARDS: DashboardCardConfig[] = [
  { id: 'kpi_summary', visible: true, order: 0 },
  { id: 'platform_status', visible: true, order: 1 },
  { id: 'usage_trend', visible: true, order: 2 },
  { id: 'recent_activity', visible: true, order: 3 },
  { id: 'module_matrix', visible: true, order: 4 },
];

export const MODULE_STATUS_MATRIX: ModuleStatusSummary[] = [
  {
    id: 'overview',
    status: 'implemented',
    target_version: 'V0.1',
    note: '全局状态总览、真实用量指标与趋势图、实时事件流与自定义卡片布局已上线。',
  },
  {
    id: 'usage',
    status: 'implemented',
    target_version: 'V0.2',
    note: 'Provider Adapter 采集、本机 Claude Code 扫描、Token/费用分离核算、额度监控与导入已实现。',
  },
  {
    id: 'agents',
    status: 'not_implemented',
    target_version: 'V0.3',
    note: 'Claude Code、Codex、Gemini CLI 运行时管理与多 Agent 协作计划在 V0.3 交付。',
  },
  {
    id: 'models',
    status: 'not_implemented',
    target_version: 'V0.4',
    note: '模型目录、连接探测、价格版本与模型对比计划在 V0.4 交付。',
  },
  {
    id: 'prompts',
    status: 'not_implemented',
    target_version: 'V0.4',
    note: '提示词版本库、场景模板与扩展快捷插入计划在 V0.4 交付。',
  },
  {
    id: 'automations',
    status: 'not_implemented',
    target_version: 'V0.5',
    note: '定时报告、额度预警与事件驱动自动化规则引擎计划在 V0.5 交付。',
  },
  {
    id: 'workspaces',
    status: 'not_implemented',
    target_version: 'V0.5',
    note: '项目文档索引与多 Agent 受控上下文清单共享计划在 V0.5 交付。',
  },
  {
    id: 'settings',
    status: 'implemented',
    target_version: 'V0.1',
    note: '主题与语言、服务诊断、客户端配对撤销、在线备份与脱敏日志查看已实现。',
  },
];
