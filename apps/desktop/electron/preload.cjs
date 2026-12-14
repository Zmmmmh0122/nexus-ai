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
  onEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('nexus:event', listener);
    return () => ipcRenderer.removeListener('nexus:event', listener);
  },
});
