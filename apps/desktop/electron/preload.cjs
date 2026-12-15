const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexus', {
  getSession: () => ipcRenderer.invoke('nexus:session'),
  getOverview: (range) => ipcRenderer.invoke('nexus:overview', range),
  getSettings: () => ipcRenderer.invoke('nexus:settings:get'),
  updateSettings: (patch, idempotencyKey) => ipcRenderer.invoke('nexus:settings:update', patch, idempotencyKey),
  listClients: () => ipcRenderer.invoke('nexus:clients:list'),
  revokeClient: (clientId) => ipcRenderer.invoke('nexus:clients:revoke', clientId),
  createPairingDemo: (payload) => ipcRenderer.invoke('nexus:pairing:create', payload),
  decidePairing: (pairingId, decision) => ipcRenderer.invoke('nexus:pairing:decide', pairingId, decision),
  listLogs: (limit) => ipcRenderer.invoke('nexus:logs:list', limit),
  createBackup: () => ipcRenderer.invoke('nexus:backup:create'),
  exportData: () => ipcRenderer.invoke('nexus:export:create'),
  // V0.2 Usage Intelligence
  getUsageSummary: (range) => ipcRenderer.invoke('nexus:usage:summary', range),
  importUsage: (payload) => ipcRenderer.invoke('nexus:usage:import', payload),
  listConnections: () => ipcRenderer.invoke('nexus:connections:list'),
  createConnection: (payload) => ipcRenderer.invoke('nexus:connections:create', payload),
  syncConnection: (id) => ipcRenderer.invoke('nexus:connections:sync', id),
  deleteConnection: (id) => ipcRenderer.invoke('nexus:connections:delete', id),
  listCharges: () => ipcRenderer.invoke('nexus:charges:list'),
  createCharge: (payload) => ipcRenderer.invoke('nexus:charges:create', payload),
  listQuotas: () => ipcRenderer.invoke('nexus:quotas:list'),
  createQuota: (payload) => ipcRenderer.invoke('nexus:quotas:create', payload),
  listPrices: () => ipcRenderer.invoke('nexus:prices:list'),
  // V0.3 Agent Management
  listAgents: () => ipcRenderer.invoke('nexus:agents:list'),
  discoverAgents: () => ipcRenderer.invoke('nexus:agents:discover'),
  createAgent: (payload) => ipcRenderer.invoke('nexus:agents:create', payload),
  deleteAgent: (id) => ipcRenderer.invoke('nexus:agents:delete', id),
  listTasks: () => ipcRenderer.invoke('nexus:tasks:list'),
  createTask: (payload) => ipcRenderer.invoke('nexus:tasks:create', payload),
  createPipeline: (payload) => ipcRenderer.invoke('nexus:tasks:pipeline', payload),
  updateTask: (id, payload) => ipcRenderer.invoke('nexus:tasks:update', id, payload),
  startTask: (id) => ipcRenderer.invoke('nexus:tasks:start', id),
  listApprovals: () => ipcRenderer.invoke('nexus:approvals:list'),
  decideApproval: (id, decision, autoStart) => ipcRenderer.invoke('nexus:approvals:decide', id, decision, autoStart),
  listRuns: () => ipcRenderer.invoke('nexus:runs:list'),
  listRunLogs: (runId, afterOffset) => ipcRenderer.invoke('nexus:runs:logs', runId, afterOffset),
  cancelRun: (runId) => ipcRenderer.invoke('nexus:runs:cancel', runId),
  reconcileRun: (runId, resolution) => ipcRenderer.invoke('nexus:runs:reconcile', runId, resolution),
  listArtifacts: (taskId) => ipcRenderer.invoke('nexus:artifacts:list', taskId),
  onEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('nexus:event', listener);
    return () => ipcRenderer.removeListener('nexus:event', listener);
  },
});
