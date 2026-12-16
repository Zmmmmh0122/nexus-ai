const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('node:fs');
const WebSocket = require('ws');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const SERVICE_PORT = Number(process.env.NEXUS_SERVICE_PORT || 47821);
const SERVICE_HOST = '127.0.0.1';
const SERVICE_BASE_URL = `http://${SERVICE_HOST}:${SERVICE_PORT}`;

// Only the token hash is persisted by the local service. Rotate on every launch.
const DESKTOP_TOKEN = process.env.NEXUS_DESKTOP_TOKEN || 'nx_desktop_' + crypto.randomBytes(24).toString('hex');

let mainWindow = null;
let serviceChild = null;
let wsClient = null;

function isTrustedSender(event) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  return event.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame;
}

async function serviceFetch(route, options = {}) {
  const headers = {
    Authorization: `Bearer ${DESKTOP_TOKEN}`,
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  const response = await fetch(`${SERVICE_BASE_URL}${route}`, {
    ...options,
    headers,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.message || `Service error ${response.status}`);
    err.code = data.code || 'INTERNAL_ERROR';
    throw err;
  }
  return data;
}

async function waitForService(timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${SERVICE_BASE_URL}/v1/health`, { signal: AbortSignal.timeout(1000) });
      if (res.ok && (await res.json()).status === 'healthy') return true;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

function startLocalService() {
  const root = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..', '..', '..');
  const bundle = app.isPackaged ? path.join(root, 'service.mjs') : path.join(root, 'apps/service/dist/service.mjs');
  const bundled = fs.existsSync(bundle);
  if (app.isPackaged && !bundled) throw new Error('Missing service.mjs');
  const args = bundled ? [bundle] : [
    '--import', 'tsx', path.join(root, 'apps/service/src/index.ts'),
  ];

  serviceChild = spawn(bundled ? process.execPath : 'node', args, {
    cwd: root,
    env: {
      ...process.env,
      ...(bundled ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
      NEXUS_SERVICE_HOST: SERVICE_HOST,
      NEXUS_SERVICE_PORT: String(SERVICE_PORT),
      NEXUS_DESKTOP_TOKEN: DESKTOP_TOKEN,
    },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
  });
  serviceChild.on('error', (err) => {
    console.error('[nexus-desktop] Failed to start local service:', err.message);
  });
}

function connectEventStream() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    wsClient = new WebSocket(`ws://${SERVICE_HOST}:${SERVICE_PORT}/v1/events`, {
      headers: { Authorization: `Bearer ${DESKTOP_TOKEN}` },
    });
    wsClient.on('error', () => { /* close triggers a reconnect */ });
    wsClient.addEventListener('message', (msg) => {
      try {
        const parsed = JSON.parse(String(msg.data));
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('nexus:event', parsed);
        }
      } catch {
        // ignore malformed frame
      }
    });
    wsClient.addEventListener('close', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        setTimeout(connectEventStream, 2000);
      }
    });
  } catch {
    // reconnect later
  }
}

function registerIpcHandlers() {
  const guard = (fn) => async (event, ...args) => {
    if (!isTrustedSender(event)) {
      throw new Error('Untrusted IPC sender');
    }
    return fn(...args);
  };

  ipcMain.handle('nexus:session', guard(() => serviceFetch('/v1/session')));
  ipcMain.handle('nexus:overview', guard((range) => serviceFetch(`/v1/overview${range ? `?range=${encodeURIComponent(range)}` : ''}`)));
  ipcMain.handle('nexus:settings:get', guard(() => serviceFetch('/v1/settings')));
  ipcMain.handle(
    'nexus:settings:update',
    guard((patch, idempotencyKey) =>
      serviceFetch('/v1/settings', {
        method: 'PATCH',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
        body: JSON.stringify(patch),
      }),
    ),
  );
  ipcMain.handle('nexus:clients:list', guard(() => serviceFetch('/v1/clients')));
  ipcMain.handle(
    'nexus:clients:revoke',
    guard((clientId) => serviceFetch(`/v1/clients/${encodeURIComponent(clientId)}/revoke`, { method: 'POST' })),
  );
  ipcMain.handle(
    'nexus:pairing:create',
    guard((payload) =>
      fetch(`${SERVICE_BASE_URL}/v1/pairing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).then((r) => r.json()),
    ),
  );
  ipcMain.handle(
    'nexus:pairing:decide',
    guard((pairingId, decision) =>
      serviceFetch(`/v1/pairing/${encodeURIComponent(pairingId)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      }),
    ),
  );
  ipcMain.handle('nexus:logs:list', guard((limit) => serviceFetch(`/v1/logs?limit=${Number(limit) || 80}`)));
  ipcMain.handle('nexus:backup:create', guard(() => serviceFetch('/v1/backup', { method: 'POST' })));
  ipcMain.handle('nexus:export:create', guard(() => serviceFetch('/v1/export', { method: 'POST' })));

  ipcMain.handle('nexus:config:import', guard((data) => serviceFetch('/v1/import', {
    method: 'POST', body: JSON.stringify(data), headers: { 'Idempotency-Key': crypto.randomUUID() },
  })));
  ipcMain.handle('nexus:history:cleanup', guard((confirmation) => serviceFetch('/v1/cleanup', {
    method: 'POST', body: JSON.stringify(confirmation), headers: { 'Idempotency-Key': crypto.randomUUID() },
  })));

  // V0.2 Usage Intelligence IPC
  ipcMain.handle(
    'nexus:usage:summary',
    guard((range) => serviceFetch(`/v1/usage/summary${range ? `?range=${encodeURIComponent(range)}` : ''}`)),
  );
  ipcMain.handle(
    'nexus:usage:telemetry',
    guard((range, provider) => {
      const qs = new URLSearchParams();
      if (range) qs.set('range', range);
      if (provider) qs.set('provider', provider);
      const s = qs.toString();
      return serviceFetch(`/v1/usage/telemetry${s ? `?${s}` : ''}`);
    }),
  );
  ipcMain.handle(
    'nexus:usage:import',
    guard((payload) => serviceFetch('/v1/usage/import', { method: 'POST', body: JSON.stringify(payload) })),
  );
  ipcMain.handle('nexus:connections:list', guard(() => serviceFetch('/v1/connections')));
  ipcMain.handle(
    'nexus:connections:discoverLocal',
    guard(() => serviceFetch('/v1/connections/discover-local', { method: 'POST' })),
  );
  ipcMain.handle(
    'nexus:connections:create',
    guard((payload) => serviceFetch('/v1/connections', { method: 'POST', body: JSON.stringify(payload) })),
  );
  ipcMain.handle(
    'nexus:connections:sync',
    guard((id) => serviceFetch(`/v1/connections/${encodeURIComponent(id)}/sync`, { method: 'POST' })),
  );
  ipcMain.handle(
    'nexus:connections:delete',
    guard((id) => serviceFetch(`/v1/connections/${encodeURIComponent(id)}`, { method: 'DELETE' })),
  );
  ipcMain.handle('nexus:charges:list', guard(() => serviceFetch('/v1/charges')));
  ipcMain.handle(
    'nexus:charges:create',
    guard((payload) => serviceFetch('/v1/charges', { method: 'POST', body: JSON.stringify(payload) })),
  );
  ipcMain.handle('nexus:quotas:list', guard(() => serviceFetch('/v1/quotas')));
  ipcMain.handle(
    'nexus:quotas:create',
    guard((payload) => serviceFetch('/v1/quotas', { method: 'POST', body: JSON.stringify(payload) })),
  );
  ipcMain.handle('nexus:prices:list', guard(() => serviceFetch('/v1/prices')));

  // V0.3 Agent Management IPC
  ipcMain.handle('nexus:agents:list', guard(() => serviceFetch('/v1/agents')));
  ipcMain.handle('nexus:agents:discover', guard(() => serviceFetch('/v1/agents/discover', { method: 'POST' })));
  ipcMain.handle(
    'nexus:agents:create',
    guard((payload) => serviceFetch('/v1/agents', { method: 'POST', body: JSON.stringify(payload) })),
  );
  ipcMain.handle(
    'nexus:agents:delete',
    guard((id) => serviceFetch(`/v1/agents/${encodeURIComponent(id)}`, { method: 'DELETE' })),
  );
  ipcMain.handle('nexus:tasks:list', guard(() => serviceFetch('/v1/tasks')));
  ipcMain.handle(
    'nexus:tasks:create',
    guard((payload) => serviceFetch('/v1/tasks', { method: 'POST', body: JSON.stringify(payload) })),
  );
  ipcMain.handle(
    'nexus:tasks:pipeline',
    guard((payload) => serviceFetch('/v1/tasks/pipeline', { method: 'POST', body: JSON.stringify(payload) })),
  );
  ipcMain.handle(
    'nexus:tasks:update',
    guard((id, payload) => serviceFetch(`/v1/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) })),
  );
  ipcMain.handle(
    'nexus:tasks:start',
    guard((id) => serviceFetch(`/v1/tasks/${encodeURIComponent(id)}/start`, { method: 'POST' })),
  );
  ipcMain.handle('nexus:approvals:list', guard(() => serviceFetch('/v1/approvals')));
  ipcMain.handle(
    'nexus:approvals:decide',
    guard((id, decision, autoStart = true) =>
      serviceFetch(`/v1/approvals/${encodeURIComponent(id)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, auto_start: autoStart }),
      }),
    ),
  );
  ipcMain.handle('nexus:runs:list', guard(() => serviceFetch('/v1/runs')));
  ipcMain.handle(
    'nexus:runs:logs',
    guard((runId, afterOffset = 0) =>
      serviceFetch(`/v1/runs/${encodeURIComponent(runId)}/logs?after=${Number(afterOffset) || 0}`),
    ),
  );
  ipcMain.handle(
    'nexus:runs:cancel',
    guard((runId) => serviceFetch(`/v1/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' })),
  );
  ipcMain.handle(
    'nexus:runs:reconcile',
    guard((runId, resolution) =>
      serviceFetch(`/v1/runs/${encodeURIComponent(runId)}/reconcile`, {
        method: 'POST',
        body: JSON.stringify({ resolution }),
      }),
    ),
  );
  ipcMain.handle(
    'nexus:artifacts:list',
    guard((taskId) =>
      serviceFetch(`/v1/artifacts${taskId ? `?taskId=${encodeURIComponent(taskId)}` : ''}`),
    ),
  );

  // V0.4 Model Center & Prompt Center IPC
  ipcMain.handle('nexus:models:list', guard(() => serviceFetch('/v1/models')));
  ipcMain.handle(
    'nexus:models:upsert',
    guard((payload) => serviceFetch('/v1/models', { method: 'POST', body: JSON.stringify(payload) })),
  );
  ipcMain.handle(
    'nexus:models:delete',
    guard((id) => serviceFetch(`/v1/models/${encodeURIComponent(id)}`, { method: 'DELETE' })),
  );
  ipcMain.handle(
    'nexus:models:recommend',
    guard((scenario, maxInputPer1m) =>
      serviceFetch(
        `/v1/models/recommend?scenario=${encodeURIComponent(scenario || 'coding')}${
          maxInputPer1m ? `&maxInputPer1m=${encodeURIComponent(maxInputPer1m)}` : ''
        }`,
      ),
    ),
  );
  ipcMain.handle(
    'nexus:models:bind',
    guard((scenario, modelCatalogId) =>
      serviceFetch('/v1/models/bindings', {
        method: 'POST',
        body: JSON.stringify({ scenario, model_catalog_id: modelCatalogId }),
      }),
    ),
  );

  ipcMain.handle(
    'nexus:prompts:list',
    guard((params = {}) => {
      const qs = new URLSearchParams();
      if (params.category) qs.set('category', params.category);
      if (params.q) qs.set('q', params.q);
      if (params.sharedOnly) qs.set('shared_only', 'true');
      const s = qs.toString();
      return serviceFetch(`/v1/prompts${s ? `?${s}` : ''}`);
    }),
  );
  ipcMain.handle(
    'nexus:prompts:versions',
    guard((id) => serviceFetch(`/v1/prompts/${encodeURIComponent(id)}/versions`)),
  );
  ipcMain.handle(
    'nexus:prompts:create',
    guard((payload) => serviceFetch('/v1/prompts', { method: 'POST', body: JSON.stringify(payload) })),
  );
  ipcMain.handle(
    'nexus:prompts:update',
    guard((id, payload) =>
      serviceFetch(`/v1/prompts/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    ),
  );
  ipcMain.handle(
    'nexus:prompts:delete',
    guard((id) => serviceFetch(`/v1/prompts/${encodeURIComponent(id)}`, { method: 'DELETE' })),
  );
  ipcMain.handle(
    'nexus:prompts:render',
    guard((id, values) =>
      serviceFetch(`/v1/prompts/${encodeURIComponent(id)}/render`, {
        method: 'POST',
        body: JSON.stringify({ values }),
      }),
    ),
  );
  ipcMain.handle(
    'nexus:prompts:optimize',
    guard((draft, targetModelFamily) =>
      serviceFetch('/v1/prompts/optimize', {
        method: 'POST',
        body: JSON.stringify({ draft, target_model_family: targetModelFamily }),
      }),
    ),
  );

  // V0.5 Workspaces, Automations & Notifications IPC
  ipcMain.handle(
    'nexus:dialog:pickDirectory',
    guard(async () => {
      if (!mainWindow) return null;
      const result = await dialog.showOpenDialog(mainWindow, {
        title: '选择项目根目录关联到智枢工作空间（只读索引，绝不删除现有文件）',
        properties: ['openDirectory'],
      });
      if (result.canceled || !result.filePaths || result.filePaths.length === 0) return null;
      return result.filePaths[0];
    }),
  );
  ipcMain.handle('nexus:workspaces:list', guard(() => serviceFetch('/v1/workspaces')));
  ipcMain.handle(
    'nexus:workspaces:create',
    guard((payload) => serviceFetch('/v1/workspaces', { method: 'POST', body: JSON.stringify(payload) })),
  );
  ipcMain.handle(
    'nexus:workspaces:detail',
    guard((id) => serviceFetch(`/v1/workspaces/${encodeURIComponent(id)}`)),
  );
  ipcMain.handle(
    'nexus:workspaces:index',
    guard((id) => serviceFetch(`/v1/workspaces/${encodeURIComponent(id)}/index`, { method: 'POST' })),
  );
  ipcMain.handle(
    'nexus:workspaces:scaffold',
    guard((id) => serviceFetch(`/v1/workspaces/${encodeURIComponent(id)}/scaffold`, { method: 'POST' })),
  );
  ipcMain.handle(
    'nexus:workspaces:createManifest',
    guard((id, payload) =>
      serviceFetch(`/v1/workspaces/${encodeURIComponent(id)}/manifests`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    ),
  );
  ipcMain.handle(
    'nexus:workspaces:remove',
    guard((id) => serviceFetch(`/v1/workspaces/${encodeURIComponent(id)}`, { method: 'DELETE' })),
  );

  ipcMain.handle('nexus:automations:listRules', guard(() => serviceFetch('/v1/automations/rules')));
  ipcMain.handle(
    'nexus:automations:createRule',
    guard((payload) => serviceFetch('/v1/automations/rules', { method: 'POST', body: JSON.stringify(payload) })),
  );
  ipcMain.handle(
    'nexus:automations:updateRule',
    guard((id, payload) =>
      serviceFetch(`/v1/automations/rules/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    ),
  );
  ipcMain.handle(
    'nexus:automations:deleteRule',
    guard((id) => serviceFetch(`/v1/automations/rules/${encodeURIComponent(id)}`, { method: 'DELETE' })),
  );
  ipcMain.handle(
    'nexus:automations:runRule',
    guard((id) => serviceFetch(`/v1/automations/rules/${encodeURIComponent(id)}/run`, { method: 'POST' })),
  );
  ipcMain.handle(
    'nexus:automations:evaluate',
    guard(() => serviceFetch('/v1/automations/evaluate', { method: 'POST', body: '{}' })),
  );
  ipcMain.handle('nexus:automations:listRuns', guard(() => serviceFetch('/v1/automations/runs')));

  ipcMain.handle(
    'nexus:notifications:list',
    guard((unreadOnly) => serviceFetch(`/v1/notifications${unreadOnly ? '?unread_only=true' : ''}`)),
  );
  ipcMain.handle(
    'nexus:notifications:markRead',
    guard((id) => serviceFetch(`/v1/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' })),
  );
  ipcMain.handle(
    'nexus:notifications:markAllRead',
    guard(() => serviceFetch('/v1/notifications/read-all', { method: 'POST' })),
  );
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0C0A14',
    title: 'Nexus AI（智枢）',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0C0A14',
      symbolColor: '#A78BFA',
      height: 38,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  const devUrl = !app.isPackaged && process.env.NEXUS_DEV_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });

  app.whenReady().then(async () => {
    if (!(await waitForService(500))) {
      startLocalService();
      if (!(await waitForService())) throw new Error('The local service did not start.');
    } else if (!process.env.NEXUS_DESKTOP_TOKEN) {
      throw new Error('The service port is already in use.');
    }
    const session = await serviceFetch('/v1/session');
    if (session.health?.app_version !== app.getVersion()) throw new Error('Incompatible local service version.');
    registerIpcHandlers();
    createWindow();
    connectEventStream();
  }).catch((err) => {
    dialog.showErrorBox('Nexus AI', err.message + '\n请退出旧版智枢，并检查本地服务端口 ' + SERVICE_PORT + '。');
    app.quit();
  });
}

app.on('before-quit', () => {
  wsClient?.close();
  if (serviceChild?.connected) serviceChild.disconnect();
});

app.on('window-all-closed', () => app.quit());
