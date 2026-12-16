import type { NexusBridge } from './api';

function getBrowserPreviewConfig(): { baseUrl: string; token: string } {
  const params = new URLSearchParams(window.location.search);
  const port = params.get('servicePort') || import.meta.env.VITE_NEXUS_SERVICE_PORT || '47821';
  const token = params.get('token') || (import.meta.env.DEV ? import.meta.env.VITE_NEXUS_DESKTOP_TOKEN : '') || '';
  return { baseUrl: `http://127.0.0.1:${port}`, token };
}

async function browserFetch<T>(route: string, options: RequestInit = {}): Promise<T> {
  const { baseUrl, token } = getBrowserPreviewConfig();
  const res = await fetch(`${baseUrl}${route}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { message?: string }).message || `HTTP ${res.status}`);
  }
  return data as T;
}

export const browserFallbackBridge: NexusBridge = {
  getSession: () => browserFetch('/v1/session'),
  getOverview: (range) => browserFetch(`/v1/overview${range ? `?range=${range}` : ''}`),
  getSettings: () => browserFetch('/v1/settings'),
  updateSettings: (patch, idempotencyKey) =>
    browserFetch('/v1/settings', {
      method: 'PATCH',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
      body: JSON.stringify(patch),
    }),
  listClients: () => browserFetch('/v1/clients'),
  revokeClient: (clientId) => browserFetch(`/v1/clients/${encodeURIComponent(clientId)}/revoke`, { method: 'POST' }),
  createPairingDemo: (payload) =>
    browserFetch('/v1/pairing', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  decidePairing: (pairingId, decision) =>
    browserFetch(`/v1/pairing/${encodeURIComponent(pairingId)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),
  listLogs: (limit = 80) => browserFetch(`/v1/logs?limit=${limit}`),
  createBackup: () => browserFetch('/v1/backup', { method: 'POST' }),
  exportData: () => browserFetch('/v1/export', { method: 'POST' }),
  importData: (data) => browserFetch('/v1/import', {
    method: 'POST', body: JSON.stringify(data), headers: { 'Idempotency-Key': crypto.randomUUID() },
  }),
  cleanupHistory: (confirmation) => browserFetch('/v1/cleanup', {
    method: 'POST', body: JSON.stringify(confirmation), headers: { 'Idempotency-Key': crypto.randomUUID() },
  }),
  getUsageSummary: (range) => browserFetch(`/v1/usage/summary${range ? `?range=${range}` : ''}`),
  getTelemetryDashboard: (range, provider) => {
    const qs = new URLSearchParams();
    if (range) qs.set('range', range);
    if (provider) qs.set('provider', provider);
    const s = qs.toString();
    return browserFetch(`/v1/usage/telemetry${s ? `?${s}` : ''}`);
  },
  importUsage: (payload) => browserFetch('/v1/usage/import', { method: 'POST', body: JSON.stringify(payload) }),
  listConnections: () => browserFetch('/v1/connections'),
  discoverLocalAccounts: () => browserFetch('/v1/connections/discover-local', { method: 'POST' }),
  createConnection: (payload) => browserFetch('/v1/connections', { method: 'POST', body: JSON.stringify(payload) }),
  syncConnection: (id) => browserFetch(`/v1/connections/${encodeURIComponent(id)}/sync`, { method: 'POST' }),
  deleteConnection: (id) => browserFetch(`/v1/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listCharges: () => browserFetch('/v1/charges'),
  createCharge: (payload) => browserFetch('/v1/charges', { method: 'POST', body: JSON.stringify(payload) }),
  listQuotas: () => browserFetch('/v1/quotas'),
  createQuota: (payload) => browserFetch('/v1/quotas', { method: 'POST', body: JSON.stringify(payload) }),
  listPrices: () => browserFetch('/v1/prices'),
  listAgents: () => browserFetch('/v1/agents'),
  discoverAgents: () => browserFetch('/v1/agents/discover', { method: 'POST' }),
  createAgent: (payload) => browserFetch('/v1/agents', { method: 'POST', body: JSON.stringify(payload) }),
  deleteAgent: (id) => browserFetch(`/v1/agents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listTasks: () => browserFetch('/v1/tasks'),
  createTask: (payload) => browserFetch('/v1/tasks', { method: 'POST', body: JSON.stringify(payload) }),
  createPipeline: (payload) => browserFetch('/v1/tasks/pipeline', { method: 'POST', body: JSON.stringify(payload) }),
  updateTask: (id, payload) =>
    browserFetch(`/v1/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  startTask: (id) => browserFetch(`/v1/tasks/${encodeURIComponent(id)}/start`, { method: 'POST' }),
  listApprovals: () => browserFetch('/v1/approvals'),
  decideApproval: (id, decision, autoStart = true) =>
    browserFetch(`/v1/approvals/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, auto_start: autoStart }),
    }),
  listRuns: () => browserFetch('/v1/runs'),
  listRunLogs: (runId, afterOffset = 0) =>
    browserFetch(`/v1/runs/${encodeURIComponent(runId)}/logs?after=${afterOffset}`),
  cancelRun: (runId) => browserFetch(`/v1/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' }),
  reconcileRun: (runId, resolution) =>
    browserFetch(`/v1/runs/${encodeURIComponent(runId)}/reconcile`, {
      method: 'POST',
      body: JSON.stringify({ resolution }),
    }),
  listArtifacts: (taskId) =>
    browserFetch(`/v1/artifacts${taskId ? `?taskId=${encodeURIComponent(taskId)}` : ''}`),
  listModels: () => browserFetch('/v1/models'),
  upsertModel: (payload) => browserFetch('/v1/models', { method: 'POST', body: JSON.stringify(payload) }),
  deleteModel: (id) => browserFetch(`/v1/models/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  recommendModels: (scenario, maxInputPer1m) =>
    browserFetch(
      `/v1/models/recommend?scenario=${encodeURIComponent(scenario)}${
        maxInputPer1m ? `&maxInputPer1m=${encodeURIComponent(String(maxInputPer1m))}` : ''
      }`,
    ),
  setModelBinding: (scenario, modelCatalogId) =>
    browserFetch('/v1/models/bindings', {
      method: 'POST',
      body: JSON.stringify({ scenario, model_catalog_id: modelCatalogId }),
    }),
  listPrompts: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.category) qs.set('category', params.category);
    if (params.q) qs.set('q', params.q);
    if (params.sharedOnly) qs.set('shared_only', 'true');
    const s = qs.toString();
    return browserFetch(`/v1/prompts${s ? `?${s}` : ''}`);
  },
  listPromptVersions: (id) => browserFetch(`/v1/prompts/${encodeURIComponent(id)}/versions`),
  createPrompt: (payload) => browserFetch('/v1/prompts', { method: 'POST', body: JSON.stringify(payload) }),
  updatePrompt: (id, payload) =>
    browserFetch(`/v1/prompts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deletePrompt: (id) => browserFetch(`/v1/prompts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  renderPrompt: (id, values) =>
    browserFetch(`/v1/prompts/${encodeURIComponent(id)}/render`, {
      method: 'POST',
      body: JSON.stringify({ values }),
    }),
  optimizePrompt: (draft, targetModelFamily) =>
    browserFetch('/v1/prompts/optimize', {
      method: 'POST',
      body: JSON.stringify({ draft, target_model_family: targetModelFamily }),
    }),
  pickDirectory: async () => null,
  listWorkspaces: () => browserFetch('/v1/workspaces'),
  createWorkspace: (payload) => browserFetch('/v1/workspaces', { method: 'POST', body: JSON.stringify(payload) }),
  getWorkspaceDetail: (id) => browserFetch(`/v1/workspaces/${encodeURIComponent(id)}`),
  indexWorkspace: (id) => browserFetch(`/v1/workspaces/${encodeURIComponent(id)}/index`, { method: 'POST' }),
  scaffoldWorkspaceDocs: (id) => browserFetch(`/v1/workspaces/${encodeURIComponent(id)}/scaffold`, { method: 'POST' }),
  createContextManifest: (id, payload) =>
    browserFetch(`/v1/workspaces/${encodeURIComponent(id)}/manifests`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  removeWorkspace: (id) => browserFetch(`/v1/workspaces/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listAutomationRules: () => browserFetch('/v1/automations/rules'),
  createAutomationRule: (payload) =>
    browserFetch('/v1/automations/rules', { method: 'POST', body: JSON.stringify(payload) }),
  updateAutomationRule: (id, payload) =>
    browserFetch(`/v1/automations/rules/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteAutomationRule: (id) =>
    browserFetch(`/v1/automations/rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  runAutomationRule: (id) =>
    browserFetch(`/v1/automations/rules/${encodeURIComponent(id)}/run`, { method: 'POST' }),
  evaluateAutomations: () => browserFetch('/v1/automations/evaluate', { method: 'POST', body: '{}' }),
  listAutomationRuns: () => browserFetch('/v1/automations/runs'),
  listNotifications: (unreadOnly) =>
    browserFetch(`/v1/notifications${unreadOnly ? '?unread_only=true' : ''}`),
  markNotificationRead: (id) =>
    browserFetch(`/v1/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
  markAllNotificationsRead: () => browserFetch('/v1/notifications/read-all', { method: 'POST' }),
  onEvent: () => () => {},
};
