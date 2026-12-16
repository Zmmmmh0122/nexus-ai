import type {
  AgentRecord,
  CleanupSummary,
  Configuration,
  ImportSummary,
  ApprovalRecord,
  ArtifactRecord,
  AutomationRuleRecord,
  AutomationRunRecord,
  ChargeRecord,
  ClientRecord,
  ConnectionRecord,
  ContextManifestRecord,
  CreateAgentInput,
  CreateAutomationRuleInput,
  CreateChargeInput,
  CreateConnectionInput,
  CreateContextManifestInput,
  CreatePipelineInput,
  CreatePromptInput,
  CreateQuotaSnapshotInput,
  CreateTaskInput,
  CreateWorkspaceInput,
  EventEnvelope,
  LogEntry,
  ModelCatalogRecord,
  ModelTaskScenario,
  NotificationRecord,
  OverviewSnapshot,
  PairingRequestRecord,
  PriceVersion,
  PromptRecord,
  PromptVersionRecord,
  QuotaSnapshotRecord,
  RunLogChunk,
  RunRecord,
  SessionInfo,
  Settings,
  TaskRecord,
  TelemetryDashboardData,
  TimeRange,
  UpdateAutomationRuleInput,
  UpdatePromptInput,
  UpdateSettingsInput,
  UpdateTaskInput,
  UpsertModelInput,
  UsageSummary,
  WorkspaceDocRecord,
  WorkspaceFileEntry,
  WorkspaceRecord,
} from '@nexus-ai/contracts';

export interface NexusBridge {
  getSession: () => Promise<SessionInfo>;
  getOverview: (range?: TimeRange) => Promise<OverviewSnapshot>;
  getSettings: () => Promise<Settings>;
  updateSettings: (patch: UpdateSettingsInput, idempotencyKey?: string) => Promise<Settings>;
  listClients: () => Promise<{ clients: ClientRecord[]; pairing_requests: PairingRequestRecord[] }>;
  revokeClient: (clientId: string) => Promise<{ revoked: boolean; client_id: string }>;
  createPairingDemo: (payload: {
    kind: 'extension';
    name: string;
    browser?: string;
    extension_origin?: string;
  }) => Promise<PairingRequestRecord>;
  decidePairing: (pairingId: string, decision: 'approve' | 'reject') => Promise<{ status: string }>;
  listLogs: (limit?: number) => Promise<{ items: LogEntry[] }>;
  createBackup: () => Promise<{ path: string; size_bytes: number; created_at: string }>;
  exportData: () => Promise<Configuration>;
  importData: (data: unknown) => Promise<ImportSummary>;
  cleanupHistory: (confirmation: { confirm: true }) => Promise<CleanupSummary>;
  // V0.2 Usage Intelligence
  getUsageSummary: (range?: TimeRange) => Promise<UsageSummary>;
  getTelemetryDashboard: (range?: TimeRange, provider?: string) => Promise<TelemetryDashboardData>;
  importUsage: (payload: { raw_text?: string; provider?: string; source?: string }) => Promise<{
    inserted: number;
    duplicates: number;
  }>;
  listConnections: () => Promise<{ items: ConnectionRecord[] }>;
  discoverLocalAccounts: () => Promise<{
    discovered_connections: number;
    synced_connections: number;
    inserted_facts: number;
    quotas_updated: number;
    details: string[];
  }>;
  createConnection: (payload: CreateConnectionInput) => Promise<{ connection: ConnectionRecord; probe_detail: string }>;
  syncConnection: (id: string) => Promise<{
    status: string;
    inserted_facts: number;
    duplicate_facts: number;
    quotas_updated: number;
    detail: string;
  }>;
  deleteConnection: (id: string) => Promise<{ deleted: boolean }>;
  listCharges: () => Promise<{ items: ChargeRecord[] }>;
  createCharge: (payload: CreateChargeInput) => Promise<{ charge: ChargeRecord; inserted: boolean }>;
  listQuotas: () => Promise<{ items: QuotaSnapshotRecord[] }>;
  createQuota: (payload: CreateQuotaSnapshotInput) => Promise<QuotaSnapshotRecord>;
  listPrices: () => Promise<{ items: PriceVersion[] }>;
  // V0.3 Agent Management
  listAgents: () => Promise<{ items: AgentRecord[] }>;
  discoverAgents: () => Promise<{ items: AgentRecord[] }>;
  createAgent: (payload: CreateAgentInput) => Promise<AgentRecord>;
  deleteAgent: (id: string) => Promise<{ deleted: boolean }>;
  listTasks: () => Promise<{ items: TaskRecord[] }>;
  createTask: (payload: CreateTaskInput) => Promise<{ task: TaskRecord; approval?: ApprovalRecord }>;
  createPipeline: (payload: CreatePipelineInput) => Promise<{ tasks: TaskRecord[] }>;
  updateTask: (id: string, payload: UpdateTaskInput) => Promise<{ task: TaskRecord; invalidatedApprovals: number }>;
  startTask: (id: string) => Promise<{ run: RunRecord }>;
  listApprovals: () => Promise<{ items: ApprovalRecord[] }>;
  decideApproval: (
    id: string,
    decision: 'approve' | 'reject',
    autoStart?: boolean,
  ) => Promise<{ approval: ApprovalRecord; task: TaskRecord; run: RunRecord | null }>;
  listRuns: () => Promise<{ items: RunRecord[] }>;
  listRunLogs: (runId: string, afterOffset?: number) => Promise<{ items: RunLogChunk[] }>;
  cancelRun: (runId: string) => Promise<{ cancel_requested: boolean }>;
  reconcileRun: (runId: string, resolution: 'failed' | 'cancelled') => Promise<{ run: RunRecord }>;
  listArtifacts: (taskId?: string) => Promise<{ items: ArtifactRecord[] }>;
  // V0.4 Model Center & Prompt Center
  listModels: () => Promise<{ items: ModelCatalogRecord[]; bindings: Record<string, string> }>;
  upsertModel: (payload: UpsertModelInput) => Promise<ModelCatalogRecord>;
  deleteModel: (id: string) => Promise<{ deleted: boolean }>;
  recommendModels: (
    scenario: ModelTaskScenario,
    maxInputPer1m?: number,
  ) => Promise<{ scenario: ModelTaskScenario; advisory_only: boolean; items: Array<{ model: ModelCatalogRecord; reason: string }> }>;
  setModelBinding: (scenario: ModelTaskScenario, modelCatalogId: string) => Promise<{ bindings: Record<string, string> }>;
  listPrompts: (params?: { category?: string; q?: string; sharedOnly?: boolean }) => Promise<{ items: PromptRecord[] }>;
  listPromptVersions: (id: string) => Promise<{ items: PromptVersionRecord[] }>;
  createPrompt: (payload: CreatePromptInput) => Promise<PromptRecord>;
  updatePrompt: (id: string, payload: UpdatePromptInput) => Promise<PromptRecord>;
  deletePrompt: (id: string) => Promise<{ deleted: boolean }>;
  renderPrompt: (id: string, values: Record<string, string>) => Promise<{ prompt_id: string; version: number; rendered: string }>;
  optimizePrompt: (
    draft: string,
    targetModelFamily: 'general' | 'claude' | 'gpt' | 'gemini' | 'reasoning',
  ) => Promise<{ optimized: string; improvements: string[]; mode: string }>;
  // V0.5 Workspaces, Automations & Notifications
  pickDirectory: () => Promise<string | null>;
  listWorkspaces: () => Promise<{ items: WorkspaceRecord[] }>;
  createWorkspace: (payload: CreateWorkspaceInput) => Promise<{ workspace: WorkspaceRecord; scaffolded_docs: string[] }>;
  getWorkspaceDetail: (id: string) => Promise<{
    workspace: WorkspaceRecord;
    documents: WorkspaceDocRecord[];
    manifests: ContextManifestRecord[];
    top_files: WorkspaceFileEntry[];
    tasks: TaskRecord[];
  }>;
  indexWorkspace: (id: string) => Promise<{ workspace: WorkspaceRecord; documents: WorkspaceDocRecord[] }>;
  scaffoldWorkspaceDocs: (id: string) => Promise<{
    created_files: string[];
    workspace: WorkspaceRecord;
    documents: WorkspaceDocRecord[];
  }>;
  createContextManifest: (id: string, payload: CreateContextManifestInput) => Promise<ContextManifestRecord>;
  removeWorkspace: (id: string) => Promise<{ unlinked: boolean; disk_files_deleted: boolean; root_path: string }>;
  listAutomationRules: () => Promise<{ items: AutomationRuleRecord[] }>;
  createAutomationRule: (payload: CreateAutomationRuleInput) => Promise<AutomationRuleRecord>;
  updateAutomationRule: (id: string, payload: UpdateAutomationRuleInput) => Promise<AutomationRuleRecord>;
  deleteAutomationRule: (id: string) => Promise<{ deleted: boolean }>;
  runAutomationRule: (id: string) => Promise<{ run: AutomationRunRecord; notification: NotificationRecord | null }>;
  evaluateAutomations: () => Promise<{ evaluated_at: string; runs: AutomationRunRecord[] }>;
  listAutomationRuns: () => Promise<{ items: AutomationRunRecord[] }>;
  listNotifications: (unreadOnly?: boolean) => Promise<{ items: NotificationRecord[]; unread_count: number }>;
  markNotificationRead: (id: string) => Promise<{ read: boolean }>;
  markAllNotificationsRead: () => Promise<{ marked_read: number }>;
  onEvent: (callback: (msg: { kind: string; data?: EventEnvelope }) => void) => () => void;
}

declare global {
  interface Window {
    nexus?: NexusBridge;
  }
}

let preview: NexusBridge | undefined;

export async function initializeBridge() {
  if (!window.nexus) preview = (await import('./browser-preview')).browserFallbackBridge;
}

export function getNexusApi(): NexusBridge {
  const api = window.nexus ?? preview;
  if (!api) throw new Error('Nexus bridge unavailable');
  return api;
}
