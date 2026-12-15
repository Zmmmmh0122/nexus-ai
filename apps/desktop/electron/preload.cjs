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
  onEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('nexus:event', listener);
    return () => ipcRenderer.removeListener('nexus:event', listener);
  },
});
