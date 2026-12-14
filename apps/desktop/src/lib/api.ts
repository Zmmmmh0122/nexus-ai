import type {
  ClientRecord,
  EventEnvelope,
  LogEntry,
  OverviewSnapshot,
  PairingRequestRecord,
  SessionInfo,
  Settings,
  TimeRange,
  UpdateSettingsInput,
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
  exportData: () => Promise<Record<string, unknown>>;
  onEvent: (callback: (msg: { kind: string; data?: EventEnvelope }) => void) => () => void;
}

declare global {
  interface Window {
    nexus?: NexusBridge;
  }
}

function getBrowserPreviewConfig(): { baseUrl: string; token: string } {
  const params = new URLSearchParams(window.location.search);
  const port = params.get('servicePort') || import.meta.env.VITE_NEXUS_SERVICE_PORT || '47821';
  const token = params.get('token') || import.meta.env.VITE_NEXUS_DESKTOP_TOKEN || '';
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

const browserFallbackBridge: NexusBridge = {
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
  onEvent: () => () => {},
};

export function getNexusApi(): NexusBridge {
  return window.nexus ?? browserFallbackBridge;
}
