import { z } from 'zod';

export const PROTOCOL_VERSION = 1 as const;
export const APP_VERSION = '0.1.0' as const;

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

export const UsageFactSchema = z.object({
  schema_version: z.literal(1),
  id: z.string(),
  provider: z.string(),
  source: z.string(),
  source_kind: z.string(),
  connection_id: z.string(),
  account_id: z.string(),
  workspace_id: z.string().nullable(),
  run_id: z.string().nullable(),
  model: z.string(),
  source_record_id: z.string(),
  granularity: z.enum(['request', 'hourly', 'daily', 'period']),
  timestamp: z.string(),
  observed_at: z.string(),
  input_tokens: z.number().int().nonnegative().nullable(),
  output_tokens: z.number().int().nonnegative().nullable(),
  cache_tokens: z.number().int().nonnegative().nullable(),
  reasoning_tokens: z.number().int().nonnegative().nullable(),
  cost: z.string().nullable(),
  currency: z.string().nullable(),
  measurement: MeasurementSchema,
  coverage: CoverageSchema,
  parser_version: z.string(),
});
export type UsageFact = z.infer<typeof UsageFactSchema>;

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
    note: '全局状态总览、实时事件流、自定义卡片布局与可信度标识已接入本地服务。',
  },
  {
    id: 'usage',
    status: 'not_implemented',
    target_version: 'V0.2',
    note: 'Provider Adapter 采集框架、Token 核算、费用对账与额度监控计划在 V0.2 交付。',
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
