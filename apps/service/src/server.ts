import crypto from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { URL } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  APP_VERSION,
  CreatePairingInputSchema,
  MODULE_STATUS_MATRIX,
  PROTOCOL_VERSION,
  PairingDecisionInputSchema,
  UpdateSettingsInputSchema,
  type ApiError,
  type ClientRecord,
  type ErrorCode,
  type EventEnvelope,
  type OverviewSnapshot,
  type ServiceHealth,
  type TimeRange,
} from '@nexus-ai/contracts';
import {
  removeDiscovery,
  resolveNexusPaths,
  writeDiscoveryAtomic,
  type NexusPaths,
} from '@nexus-ai/platform-windows';
import { NexusStorage } from '@nexus-ai/storage';
import { LocalEventBus } from './event-bus.js';
import { NexusLogger } from './logger.js';

export interface NexusServiceOptions {
  dataDir?: string;
  port?: number;
  host?: string;
  desktopBootstrapToken?: string;
}

interface WsClientSession {
  ws: WebSocket;
  client: ClientRecord;
}

const DESKTOP_SCOPES = [
  'overview.read',
  'usage.read',
  'settings.read',
  'settings.write',
  'clients.manage',
  'logs.read',
  'backup.create',
  'events.subscribe',
  'prompts.read',
];

function isAllowedHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const hostname = hostHeader.split(':')[0]?.toLowerCase();
  return hostname === '127.0.0.1' || hostname === 'localhost';
}

function isAllowedOrigin(originHeader: string | undefined): boolean {
  // Non-browser clients (Electron main, Native Host, Node) omit Origin
  if (!originHeader) return true;
  // Allow Electron dev server or chrome/edge extension origins only when authenticated
  if (originHeader.startsWith('http://127.0.0.1:') || originHeader.startsWith('http://localhost:')) return true;
  if (originHeader.startsWith('chrome-extension://') || originHeader.startsWith('extension://')) return true;
  return false;
}

export class NexusService {
  public readonly instanceId: string;
  public readonly paths: NexusPaths;
  public readonly storage: NexusStorage;
  public readonly logger: NexusLogger;
  public readonly eventBus: LocalEventBus;
  public readonly desktopToken: string;

  private readonly host: string;
  private readonly requestedPort: number;
  private boundPort = 0;
  private startedAt = Date.now();
  private httpServer: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private readonly wsClients = new Set<WsClientSession>();
  private unsubscribeBus: (() => void) | null = null;

  constructor(options: NexusServiceOptions = {}) {
    this.instanceId = `svc_${crypto.randomBytes(6).toString('hex')}`;
    this.host = options.host ?? '127.0.0.1';
    this.requestedPort = options.port ?? 0;
    this.paths = resolveNexusPaths(options.dataDir);
    this.storage = new NexusStorage(this.paths.dbFile);
    this.logger = new NexusLogger(this.paths.logs);
    this.eventBus = new LocalEventBus();

    const settings = this.storage.getSettings();
    this.logger.setRedactEnabled(settings.privacy_redact_logs);

    this.desktopToken = this.ensureDesktopBootstrapClient(options.desktopBootstrapToken);
  }

  private ensureDesktopBootstrapClient(providedToken?: string): string {
    const existing = this.storage.listClients().find((c) => c.client_id === 'cli_desktop_primary' && c.status === 'active');
    if (existing && providedToken) {
      return providedToken;
    }
    const token = providedToken ?? `nx_desktop_${crypto.randomBytes(24).toString('hex')}`;
    if (!existing) {
      this.storage.registerClient({
        clientId: 'cli_desktop_primary',
        kind: 'desktop',
        name: 'Nexus AI Desktop',
        scopes: DESKTOP_SCOPES,
        token,
      });
    }
    return token;
  }

  public get port(): number {
    return this.boundPort;
  }

  public get baseUrl(): string {
    return `http://${this.host}:${this.boundPort}`;
  }

  public getHealth(): ServiceHealth {
    return {
      status: 'healthy',
      instance_id: this.instanceId,
      app_version: APP_VERSION,
      protocol_version: PROTOCOL_VERSION,
      data_generation: this.storage.dataGeneration,
      uptime_seconds: Math.floor((Date.now() - this.startedAt) / 1000),
      bind_address: this.host,
      port: this.boundPort,
      sqlite_wal: this.storage.walEnabled,
      schema_version: this.storage.getSchemaVersion(),
      event_cursor: this.storage.getLatestEventSequence(),
      connected_ws_clients: this.wsClients.size,
      data_dir: this.paths.root,
    };
  }

  public async start(): Promise<{ host: string; port: number; desktopToken: string }> {
    this.startedAt = Date.now();

    this.httpServer = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res);
    });

    this.wss = new WebSocketServer({ noServer: true });
    this.httpServer.on('upgrade', (req, socket, head) => {
      this.handleWsUpgrade(req, socket, head);
    });

    this.unsubscribeBus = this.eventBus.subscribe((event) => {
      this.broadcastEvent(event);
    });

    await new Promise<void>((resolve, reject) => {
      this.httpServer!.once('error', reject);
      this.httpServer!.listen(this.requestedPort, this.host, () => {
        const addr = this.httpServer!.address();
        if (addr && typeof addr === 'object') {
          this.boundPort = addr.port;
        }
        resolve();
      });
    });

    writeDiscoveryAtomic(this.paths.discoveryFile, {
      instance_id: this.instanceId,
      protocol_version: PROTOCOL_VERSION,
      host: this.host,
      port: this.boundPort,
      pid: process.pid,
      started_at: new Date().toISOString(),
    });

    const startEvt = this.storage.appendEvent({
      type: 'service.started',
      subject: { type: 'service', id: this.instanceId },
      payload: {
        app_version: APP_VERSION,
        port: this.boundPort,
        sqlite_wal: this.storage.walEnabled,
      },
    });
    this.eventBus.publish(startEvt);
    this.logger.info('service', `Nexus local service listening on ${this.host}:${this.boundPort}`, {
      meta: { instance_id: this.instanceId, sqlite_wal: this.storage.walEnabled },
    });

    return { host: this.host, port: this.boundPort, desktopToken: this.desktopToken };
  }

  public async stop(): Promise<void> {
    if (this.unsubscribeBus) {
      this.unsubscribeBus();
      this.unsubscribeBus = null;
    }

    for (const session of this.wsClients) {
      session.ws.close(1001, 'Service shutting down');
    }
    this.wsClients.clear();

    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }

    if (this.httpServer) {
      await new Promise<void>((resolve) => this.httpServer!.close(() => resolve()));
      this.httpServer = null;
    }

    removeDiscovery(this.paths.discoveryFile);
    this.logger.info('service', 'Nexus local service stopped cleanly');
    this.storage.close();
  }

  private broadcastEvent(event: EventEnvelope): void {
    const message = JSON.stringify({ kind: 'event', data: event });
    for (const session of this.wsClients) {
      if (session.ws.readyState === session.ws.OPEN && session.client.scopes.includes('events.subscribe')) {
        session.ws.send(message);
      }
    }
  }

  private handleWsUpgrade(req: IncomingMessage, socket: import('node:stream').Duplex, head: Buffer): void {
    const reqUrl = new URL(req.url ?? '/', `http://${this.host}:${this.boundPort}`);
    if (reqUrl.pathname !== '/v1/events') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    if (!isAllowedHost(req.headers.host) || !isAllowedOrigin(req.headers.origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (!token) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const client = this.storage.authenticateToken(token);
    if (!client || !client.scopes.includes('events.subscribe')) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    this.wss!.handleUpgrade(req, socket, head, (ws) => {
      const session: WsClientSession = { ws, client };
      this.wsClients.add(session);

      const afterParam = Number(reqUrl.searchParams.get('after') ?? '0');
      const generationParam = reqUrl.searchParams.get('generation');

      if (generationParam && generationParam !== this.storage.dataGeneration) {
        ws.send(
          JSON.stringify({
            kind: 'resync_required',
            reason: 'data_generation_changed',
            data_generation: this.storage.dataGeneration,
          }),
        );
      } else if (Number.isFinite(afterParam) && afterParam >= 0) {
        const missed = this.storage.listEventsSince(afterParam, 100);
        for (const ev of missed) {
          ws.send(JSON.stringify({ kind: 'event', data: ev }));
        }
      }

      ws.send(
        JSON.stringify({
          kind: 'ready',
          event_cursor: this.storage.getLatestEventSequence(),
          data_generation: this.storage.dataGeneration,
        }),
      );

      ws.on('close', () => {
        this.wsClients.delete(session);
      });
    });
  }

  private sendJson(res: ServerResponse, statusCode: number, body: unknown, requestId: string): void {
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Request-Id': requestId,
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
  }

  private sendError(
    res: ServerResponse,
    statusCode: number,
    code: ErrorCode,
    message: string,
    requestId: string,
    retryable = false,
    details?: Record<string, unknown>,
  ): void {
    const payload: ApiError = {
      code,
      message,
      retryable,
      request_id: requestId,
      ...(details ? { details } : {}),
    };
    this.sendJson(res, statusCode, payload, requestId);
  }

  private async readJsonBody(req: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > 1024 * 1024) {
        throw new Error('PAYLOAD_TOO_LARGE');
      }
      chunks.push(buf);
    }
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (!raw) return {};
    return JSON.parse(raw);
  }

  private authenticate(req: IncomingMessage): ClientRecord | null {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return null;
    const token = header.slice(7).trim();
    if (!token) return null;
    return this.storage.authenticateToken(token);
  }

  private requireScope(client: ClientRecord, scope: string): boolean {
    return client.scopes.includes(scope);
  }

  private buildOverviewSnapshot(timeRange?: TimeRange): OverviewSnapshot {
    const settings = this.storage.getSettings();
    const connections = this.storage.listConnections();
    const now = new Date().toISOString();

    return {
      generated_at: now,
      time_range: timeRange ?? settings.dashboard_time_range,
      timezone: settings.timezone,
      event_cursor: this.storage.getLatestEventSequence(),
      data_generation: this.storage.dataGeneration,
      service: this.getHealth(),
      connections: {
        total: connections.length,
        connected: connections.filter((c) => c.status === 'connected').length,
        degraded: connections.filter((c) => c.status === 'degraded' || c.status === 'needs_auth').length,
        items: connections,
      },
      metrics: {
        today_tokens: {
          value: null,
          unit: 'tokens',
          measurement: 'unknown',
          coverage: 'unknown',
          source_label: '尚未接入平台数据源',
          reason: 'Provider Adapter 将在 V0.2 接入，当前不生成虚构数据。',
          as_of: null,
        },
        today_api_cost: {
          value: null,
          unit: 'USD',
          measurement: 'unknown',
          coverage: 'unknown',
          source_label: '尚未接入账单来源',
          reason: '待 V0.2 接入真实 API 计费或官方账单导出。',
          as_of: null,
        },
        monthly_subscription_cost: {
          value: null,
          unit: 'USD',
          measurement: 'unknown',
          coverage: 'unknown',
          source_label: '尚未登记订阅',
          reason: '订阅费用与 API 费用分离统计，待 V0.2 启用。',
          as_of: null,
        },
        active_agents: {
          value: 0,
          unit: 'agents',
          measurement: 'reported',
          coverage: 'complete',
          source_label: '本地运行时',
          reason: 'Agent 运行时管理将于 V0.3 接入。',
          as_of: now,
        },
        completed_tasks_today: {
          value: 0,
          unit: 'tasks',
          measurement: 'reported',
          coverage: 'complete',
          source_label: '本地任务调度器',
          reason: '任务协作引擎将于 V0.3 接入。',
          as_of: now,
        },
      },
      recent_events: this.storage.listRecentEvents(15),
      alerts: [
        {
          id: 'alert_v01_no_providers',
          severity: 'info',
          title: '尚未连接 AI 平台数据源',
          description: '当前处于 V0.1 基础底座阶段，未连接任何外部 AI 平台。所有用量与费用指标保持诚实的「未知」状态，绝不使用假数据。',
          created_at: now,
        },
      ],
      modules: MODULE_STATUS_MATRIX,
    };
  }

  private async handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const requestId = `req_${crypto.randomBytes(6).toString('hex')}`;
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', `http://${this.host}:${this.boundPort}`);
    const pathname = url.pathname;

    // Strict local host & origin validation
    if (!isAllowedHost(req.headers.host)) {
      this.sendError(res, 403, 'FORBIDDEN', 'Invalid Host header; only 127.0.0.1/localhost allowed.', requestId);
      return;
    }
    if (!isAllowedOrigin(req.headers.origin)) {
      this.sendError(res, 403, 'FORBIDDEN', 'Origin not permitted to access local Nexus service.', requestId);
      return;
    }

    // Minimal CORS for local Vite dev / paired extension
    if (req.headers.origin) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
    }
    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      // Public readiness endpoint (no sensitive info)
      if (method === 'GET' && pathname === '/v1/health') {
        this.sendJson(
          res,
          200,
          {
            status: 'healthy',
            protocol_version: PROTOCOL_VERSION,
            app_version: APP_VERSION,
          },
          requestId,
        );
        return;
      }

      // Unauthenticated pairing initiation for Browser Extension / Native Host
      if (method === 'POST' && pathname === '/v1/pairing') {
        const raw = await this.readJsonBody(req);
        const parsed = CreatePairingInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid pairing payload', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }
        const { pairing, event } = this.storage.createPairingRequest({
          kind: parsed.data.kind,
          name: parsed.data.name,
          browser: parsed.data.browser ?? null,
          extensionOrigin: parsed.data.extension_origin ?? null,
          requestedScopes: parsed.data.requested_scopes,
        });
        this.eventBus.publish(event);
        this.logger.info('pairing', `Pairing requested by ${pairing.name}`, {
          request_id: requestId,
          meta: { pairing_id: pairing.pairing_id, browser: pairing.browser },
        });
        this.sendJson(res, 201, pairing, requestId);
        return;
      }

      // One-time token claim for an approved pairing request
      const claimMatch = pathname.match(/^\/v1\/pairing\/([^/]+)\/claim$/);
      if (method === 'GET' && claimMatch) {
        const pairingId = claimMatch[1]!;
        const result = this.storage.claimPairingToken(pairingId);
        if (!result) {
          this.sendError(res, 404, 'NOT_FOUND', 'Pairing request not found', requestId);
          return;
        }
        this.sendJson(res, 200, result, requestId);
        return;
      }

      // All remaining endpoints require Bearer authentication
      const client = this.authenticate(req);
      if (!client) {
        this.sendError(res, 401, 'UNAUTHORIZED', 'Valid Bearer token required', requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/session') {
        this.sendJson(
          res,
          200,
          {
            client_id: client.client_id,
            kind: client.kind,
            scopes: client.scopes,
            health: this.getHealth(),
          },
          requestId,
        );
        return;
      }

      if (method === 'GET' && pathname === '/v1/overview') {
        if (!this.requireScope(client, 'overview.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing overview.read scope', requestId);
          return;
        }
        const range = url.searchParams.get('range') as TimeRange | null;
        this.sendJson(res, 200, this.buildOverviewSnapshot(range ?? undefined), requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/settings') {
        if (!this.requireScope(client, 'settings.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing settings.read scope', requestId);
          return;
        }
        this.sendJson(res, 200, this.storage.getSettings(), requestId);
        return;
      }

      if (method === 'PATCH' && pathname === '/v1/settings') {
        if (!this.requireScope(client, 'settings.write')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing settings.write scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const idempKey = req.headers['idempotency-key']?.toString();
        const requestHash = crypto.createHash('sha256').update(JSON.stringify(raw)).digest('hex');

        if (idempKey) {
          const check = this.storage.checkIdempotency(client.client_id, 'PATCH:/v1/settings', idempKey, requestHash);
          if (check.hit === 'conflict') {
            this.sendError(res, 409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key reused with different body', requestId);
            return;
          }
          if (check.hit === 'replay') {
            this.sendJson(res, check.statusCode, check.body, requestId);
            return;
          }
        }

        const parsed = UpdateSettingsInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid settings update', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }

        try {
          const { settings, event } = this.storage.updateSettings(parsed.data, client.client_id, requestId);
          this.logger.setRedactEnabled(settings.privacy_redact_logs);
          this.eventBus.publish(event);
          this.logger.info('settings', `Settings updated to v${settings.version}`, {
            request_id: requestId,
            meta: { version: settings.version, theme: settings.theme, locale: settings.locale },
          });
          if (idempKey) {
            this.storage.saveIdempotency(client.client_id, 'PATCH:/v1/settings', idempKey, requestHash, 200, settings);
          }
          this.sendJson(res, 200, settings, requestId);
        } catch (err) {
          if ((err as Error & { code?: string }).code === 'VERSION_CONFLICT') {
            this.sendError(res, 409, 'VERSION_CONFLICT', 'Settings version conflict; refresh and retry', requestId);
            return;
          }
          throw err;
        }
        return;
      }

      if (method === 'GET' && pathname === '/v1/clients') {
        if (!this.requireScope(client, 'clients.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing clients.manage scope', requestId);
          return;
        }
        this.sendJson(
          res,
          200,
          {
            clients: this.storage.listClients(),
            pairing_requests: this.storage.listPairingRequests(),
          },
          requestId,
        );
        return;
      }

      const revokeMatch = pathname.match(/^\/v1\/clients\/([^/]+)\/revoke$/);
      if (method === 'POST' && revokeMatch) {
        if (!this.requireScope(client, 'clients.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing clients.manage scope', requestId);
          return;
        }
        const targetId = revokeMatch[1]!;
        if (targetId === client.client_id) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Cannot revoke active primary desktop session', requestId);
          return;
        }
        const event = this.storage.revokeClient(targetId, client.client_id, requestId);
        if (!event) {
          this.sendError(res, 404, 'NOT_FOUND', 'Client not found or already revoked', requestId);
          return;
        }
        // Close any active WebSocket sessions belonging to the revoked client
        for (const wsSession of this.wsClients) {
          if (wsSession.client.client_id === targetId) {
            wsSession.ws.close(4003, 'Client revoked');
            this.wsClients.delete(wsSession);
          }
        }
        this.eventBus.publish(event);
        this.logger.warn('clients', `Client ${targetId} revoked`, { request_id: requestId });
        this.sendJson(res, 200, { revoked: true, client_id: targetId }, requestId);
        return;
      }

      const decisionMatch = pathname.match(/^\/v1\/pairing\/([^/]+)\/decision$/);
      if (method === 'POST' && decisionMatch) {
        if (!this.requireScope(client, 'clients.manage') || client.kind !== 'desktop') {
          this.sendError(res, 403, 'FORBIDDEN', 'Only desktop client can approve or reject pairing', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = PairingDecisionInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid pairing decision', requestId);
          return;
        }
        const result = this.storage.decidePairing(decisionMatch[1]!, parsed.data.decision, client.client_id, requestId);
        if (!result) {
          this.sendError(res, 404, 'NOT_FOUND', 'Pending pairing request not found or expired', requestId);
          return;
        }
        this.eventBus.publish(result.event);
        this.logger.info('pairing', `Pairing ${decisionMatch[1]} ${result.status}`, { request_id: requestId });
        this.sendJson(res, 200, { status: result.status, client: result.client ?? null }, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/logs') {
        if (!this.requireScope(client, 'logs.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing logs.read scope', requestId);
          return;
        }
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') ?? '80')));
        this.sendJson(res, 200, { items: this.logger.listRecent(limit) }, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/backup') {
        if (!this.requireScope(client, 'backup.create')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing backup.create scope', requestId);
          return;
        }
        const backupResult = await this.storage.createOnlineBackup(this.paths.backups);
        const event = this.storage.appendEvent({
          type: 'backup.completed',
          subject: { type: 'database', id: 'nexus.sqlite' },
          correlation_id: requestId,
          payload: { size_bytes: backupResult.size_bytes, created_at: backupResult.created_at },
        });
        this.eventBus.publish(event);
        this.logger.info('backup', 'SQLite online backup created', {
          request_id: requestId,
          meta: { size_bytes: backupResult.size_bytes },
        });
        this.sendJson(res, 201, backupResult, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/export') {
        if (!this.requireScope(client, 'settings.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing settings.read scope', requestId);
          return;
        }
        this.sendJson(
          res,
          200,
          {
            exported_at: new Date().toISOString(),
            app_version: APP_VERSION,
            schema_version: this.storage.getSchemaVersion(),
            settings: this.storage.getSettings(),
            connections: this.storage.listConnections(),
            clients: this.storage.listClients().map((c) => ({
              client_id: c.client_id,
              kind: c.kind,
              name: c.name,
              status: c.status,
              scopes: c.scopes,
              created_at: c.created_at,
            })),
            recent_events: this.storage.listRecentEvents(50),
          },
          requestId,
        );
        return;
      }

      this.sendError(res, 404, 'NOT_FOUND', `Route ${method} ${pathname} not found`, requestId);
    } catch (err) {
      this.logger.error('http', 'Unhandled request error', {
        request_id: requestId,
        meta: { method, pathname, error: err instanceof Error ? err.message : String(err) },
      });
      this.sendError(res, 500, 'INTERNAL_ERROR', 'Internal service error', requestId, true);
    }
  }
}
