import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { URL } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  APP_VERSION,
  CONFIG_MAX_BYTES,
  CleanupInputSchema,
  ConfigurationSchema,
  ImportConfigurationSchema,
  CreateAgentInputSchema,
  CreateAutomationRuleInputSchema,
  CreateChargeInputSchema,
  CreateConnectionInputSchema,
  CreateContextManifestInputSchema,
  CreatePairingInputSchema,
  CreatePipelineInputSchema,
  CreatePromptInputSchema,
  CreateQuotaSnapshotInputSchema,
  CreateTaskInputSchema,
  CreateWorkspaceInputSchema,
  MODULE_STATUS_MATRIX,
  ModelTaskScenarioSchema,
  PROTOCOL_VERSION,
  PairingDecisionInputSchema,
  UpdateAutomationRuleInputSchema,
  UpdatePromptInputSchema,
  UpdateSettingsInputSchema,
  UpdateTaskInputSchema,
  UpsertModelInputSchema,
  UsageFactInputSchema,
  type ApiError,
  type ClientRecord,
  type ErrorCode,
  type EventEnvelope,
  type OverviewSnapshot,
  type ServiceHealth,
  type TimeRange,
} from '@nexus-ai/contracts';
import { AgentRuntimeManager, probeAgentExecutable } from '@nexus-ai/agent-runtime';
import {
  WindowsCredentialVault,
  removeDiscovery,
  resolveNexusPaths,
  writeDiscoveryAtomic,
  type NexusPaths,
} from '@nexus-ai/platform-windows';
import { parseImportedUsageText, resolveAdapter } from '@nexus-ai/providers';
import { NexusStorage, optimizePromptLocally, renderPromptVariables } from '@nexus-ai/storage';
import { LocalEventBus } from './event-bus.js';
import { NexusLogger } from './logger.js';

export interface NexusServiceOptions {
  dataDir?: string;
  port?: number;
  host?: string;
  desktopBootstrapToken?: string;
  autoDiscoverLocalAccounts?: boolean;
}

interface WsClientSession {
  ws: WebSocket;
  client: ClientRecord;
}

const DESKTOP_SCOPES = [
  'overview.read',
  'usage.read',
  'usage.write',
  'connections.manage',
  'agents.read',
  'agents.manage',
  'tasks.read',
  'tasks.manage',
  'models.read',
  'models.manage',
  'prompts.read',
  'prompts.manage',
  'workspaces.read',
  'workspaces.manage',
  'automations.read',
  'automations.manage',
  'notifications.read',
  'notifications.manage',
  'settings.read',
  'settings.write',
  'clients.manage',
  'logs.read',
  'backup.create',
  'configuration.import',
  'maintenance.cleanup',
  'events.subscribe',
];

function isAllowedHost(hostHeader: string | undefined): boolean {
  return !!hostHeader && /^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/i.test(hostHeader);
}

function isAllowedOrigin(originHeader: string | undefined): boolean {
  // Non-browser clients (Electron main, Native Host, Node) omit Origin
  if (!originHeader) return true;
  // Allow Electron dev server or chrome/edge extension origins only when authenticated
  return /^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}$/.test(originHeader)
    || /^(?:chrome-extension|extension):\/\/[a-p]{32}$/.test(originHeader);
}

export class NexusService {
  public readonly instanceId: string;
  public readonly paths: NexusPaths;
  public readonly storage: NexusStorage;
  public readonly vault: WindowsCredentialVault;
  public readonly logger: NexusLogger;
  public readonly eventBus: LocalEventBus;
  public readonly runtime: AgentRuntimeManager;
  public readonly desktopToken: string;

  private readonly host: string;
  private readonly requestedPort: number;
  private readonly autoDiscoverLocal: boolean;
  private boundPort = 0;
  private startedAt = Date.now();
  private httpServer: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private readonly wsClients = new Set<WsClientSession>();
  private unsubscribeBus: (() => void) | null = null;
  private schedulerTimer: NodeJS.Timeout | null = null;
  private inAutomationHook = false;

  constructor(options: NexusServiceOptions = {}) {
    this.instanceId = `svc_${crypto.randomBytes(6).toString('hex')}`;
    this.host = options.host ?? '127.0.0.1';
    this.requestedPort = options.port ?? 0;
    this.autoDiscoverLocal = options.autoDiscoverLocalAccounts ?? false;
    this.paths = resolveNexusPaths(options.dataDir);
    this.storage = new NexusStorage(this.paths.dbFile);
    this.vault = new WindowsCredentialVault(this.paths.vault);
    this.logger = new NexusLogger(this.paths.logs);
    this.eventBus = new LocalEventBus();
    this.runtime = new AgentRuntimeManager(this.storage, (ev) => this.eventBus.publish(ev));

    const settings = this.storage.getSettings();
    this.logger.setRedactEnabled(settings.privacy_redact_logs);

    // A08: Move any crashed in-flight runs to 'reconciling' without blind re-execution
    const reconciled = this.storage.reconcileInFlightRunsOnStartup();
    if (reconciled > 0) {
      this.logger.warn('runtime', `Reconciled ${reconciled} in-flight run(s) from previous session`);
    }

    this.desktopToken = this.ensureDesktopBootstrapClient(options.desktopBootstrapToken);
  }

  private ensureDesktopBootstrapClient(providedToken?: string): string {
    const existing = this.storage.listClients().find((c) => c.client_id === 'cli_desktop_primary');
    const token = providedToken ?? `nx_desktop_${crypto.randomBytes(24).toString('hex')}`;
    if (existing) {
      this.storage.rotateClientToken('cli_desktop_primary', token, DESKTOP_SCOPES);
      return token;
    }
    this.storage.registerClient({
      clientId: 'cli_desktop_primary',
      kind: 'desktop',
      name: 'Nexus AI Desktop',
      scopes: DESKTOP_SCOPES,
      token,
    });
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
      this.handleEventDrivenAutomations(event);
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

    if (this.autoDiscoverLocal) {
      try {
        if (this.storage.listWorkspaces().length === 0 && fs.existsSync(path.join(process.cwd(), 'PROJECT.md'))) {
          const wsCreated = this.storage.createWorkspace(
            {
              name: 'Nexus AI（智枢）',
              root_path: process.cwd(),
              description: '本机当前智枢工程工作空间（自动只读关联）',
              scaffold_missing_docs: false,
            },
            'cli_desktop_primary',
            'boot_workspace_autodiscover',
          );
          this.eventBus.publish(wsCreated.event);
        }
      } catch (err) {
        this.logger.warn('workspace', `Initial workspace auto-link skipped: ${err instanceof Error ? err.message : String(err)}`);
      }

      void this.discoverAndSyncLocalAccounts('cli_desktop_primary', 'boot_autodiscover').catch((err) => {
        this.logger.warn('autodiscover', `Initial local account scan skipped: ${err instanceof Error ? err.message : String(err)}`);
      });
    }

    this.runScheduledAutomationsTick();
    this.schedulerTimer = setInterval(() => {
      this.runScheduledAutomationsTick();
    }, 30_000);
    this.schedulerTimer.unref();

    return { host: this.host, port: this.boundPort, desktopToken: this.desktopToken };
  }

  public async discoverAndSyncLocalAccounts(
    actorClientId: string,
    requestId: string,
  ): Promise<{
    discovered_connections: number;
    synced_connections: number;
    inserted_facts: number;
    quotas_updated: number;
    details: string[];
  }> {
    const presets: Array<{
      provider: 'openai' | 'anthropic' | 'google';
      source: string;
      label: string;
    }> = [
      { provider: 'openai', source: 'codex-local', label: '本机 ChatGPT / Codex 账号' },
      { provider: 'anthropic', source: 'claude-code', label: '本机 Claude Code 账号' },
      { provider: 'google', source: 'gemini-local', label: '本机 Gemini / Antigravity 账号' },
    ];

    let discoveredCount = 0;
    let syncedCount = 0;
    let totalInsertedFacts = 0;
    let totalQuotas = 0;
    const details: string[] = [];

    const existingList = this.storage.listConnections();

    for (const p of presets) {
      let targetConn = existingList.find((c) => c.provider === p.provider && c.source === p.source);
      const adapter = resolveAdapter(p.provider, p.source);
      const probe = await adapter.probe({
        connectionId: targetConn?.id ?? 'probe',
        accountId: targetConn?.account_id ?? 'probe',
        provider: p.provider,
        source: p.source,
        endpointUrl: null,
        localPath: null,
        apiKey: null,
      });

      if (!targetConn && probe.status === 'connected') {
        const created = this.storage.createConnection({
          provider: p.provider,
          source: p.source,
          accountLabel: p.label,
          endpointUrl: null,
          localPath: null,
          vaultRef: null,
          status: probe.status,
          capabilities: probe.capabilities,
          lastError: null,
          actorClientId,
          requestId,
        });
        this.eventBus.publish(created.event);
        targetConn = created.connection;
        discoveredCount++;
      }

      if (targetConn && probe.status === 'connected') {
        const internal = this.storage.getConnectionInternal(targetConn.id)!;
        const collected = await adapter.collect({
          connectionId: internal.id,
          accountId: internal.account_id,
          provider: internal.provider,
          source: internal.source,
          endpointUrl: internal.endpoint_url,
          localPath: internal.local_path,
          apiKey: null,
        });

        if (collected.usageFacts.length > 0) {
          const resIngest = this.storage.ingestUsageFacts(collected.usageFacts, requestId);
          totalInsertedFacts += resIngest.inserted;
          if (resIngest.event) this.eventBus.publish(resIngest.event);
        }
        for (const q of collected.quotas) {
          const qRes = this.storage.recordQuotaSnapshot(q, requestId);
          if (qRes.event) {
            totalQuotas++;
            this.eventBus.publish(qRes.event);
          }
        }
        this.storage.updateConnectionStatus(internal.id, {
          status: 'connected',
          capabilities: probe.capabilities,
          lastSyncAt: new Date().toISOString(),
          lastError: null,
        });
        syncedCount++;
        details.push(collected.detail);
      }
    }

    return {
      discovered_connections: discoveredCount,
      synced_connections: syncedCount,
      inserted_facts: totalInsertedFacts,
      quotas_updated: totalQuotas,
      details,
    };
  }

  public async stop(): Promise<void> {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }

    await this.runtime.shutdownAll();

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

  private runScheduledAutomationsTick(now?: Date): void {
    if (this.inAutomationHook) return;
    this.inAutomationHook = true;
    try {
      const { events } = this.storage.evaluateDueSchedules(now);
      for (const ev of events) {
        this.broadcastEvent(ev);
      }
    } catch (err) {
      this.logger.warn('automations', `Scheduled evaluation warning: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.inAutomationHook = false;
    }
  }

  private handleEventDrivenAutomations(event: EventEnvelope): void {
    // A11 Loop Guard: Never allow automation output events to re-trigger automation rules!
    if (this.inAutomationHook) return;
    if (
      event.type === 'notification.created' ||
      event.type === 'automation.executed' ||
      event.type === 'service.started' ||
      event.type === 'run.log_appended'
    ) {
      return;
    }

    this.inAutomationHook = true;
    try {
      const enabledRules = this.storage.listAutomationRules().filter((r) => r.enabled);
      const emitted: EventEnvelope[] = [];

      if (event.type === 'quota.changed') {
        const quotas = this.storage.listLatestQuotas().filter((q) => !q.stale && q.percent_used !== null);
        for (const rule of enabledRules.filter((r) => r.trigger_kind === 'quota_threshold')) {
          const threshold = Number(rule.trigger_config.threshold_percent ?? 80);
          const providerFilter = String(rule.trigger_config.provider ?? 'all');
          const breaching = quotas.filter(
            (q) =>
              (providerFilter === 'all' || q.provider === providerFilter) &&
              (q.percent_used ?? 0) >= threshold,
          );
          if (breaching.length > 0) {
            const breachSig = breaching
              .map((q) => `${q.account_id}:${q.window_id}:${q.reset_at ?? new Date().toISOString().slice(0, 10)}`)
              .sort()
              .join('|');
            const res = this.storage.executeAutomationRule(rule.id, {
              triggerSource: 'event',
              dedupKey: `quota:${rule.id}:${breachSig}`,
            });
            emitted.push(...res.events);
          }
        }
      } else if (event.type === 'run.finished') {
        const runStatus = String(event.payload.status ?? '');
        const targetTrigger =
          runStatus === 'succeeded'
            ? 'agent_run_completed'
            : runStatus === 'failed'
              ? 'agent_run_failed'
              : null;
        if (targetTrigger) {
          for (const rule of enabledRules.filter((r) => r.trigger_kind === targetTrigger)) {
            const res = this.storage.executeAutomationRule(rule.id, {
              triggerSource: 'event',
              dedupKey: `run:${rule.id}:${event.subject.id}`,
              eventPayload: { run_id: event.subject.id, ...event.payload },
            });
            emitted.push(...res.events);
          }
        }
      }

      for (const ev of emitted) {
        this.broadcastEvent(ev);
      }
    } catch (err) {
      this.logger.warn('automations', `Event automation warning: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.inAutomationHook = false;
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

  private async readJsonBody(req: IncomingMessage, limit = 1024 * 1024): Promise<unknown> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > limit) {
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
    const effectiveRange = timeRange ?? settings.dashboard_time_range;
    const connections = this.storage.listConnections();
    const usageSummary = this.storage.getUsageSummary(effectiveRange, settings.timezone);
    const todaySummary = this.storage.getUsageSummary('24h', settings.timezone);
    const monthSummary = this.storage.getUsageSummary('30d', settings.timezone);
    const now = new Date().toISOString();

    const todayUsd = todaySummary.costs_by_currency.find((c) => c.currency === 'USD');
    const monthUsd = monthSummary.costs_by_currency.find((c) => c.currency === 'USD');
    const hasTodayApiActual = todayUsd && Number(todayUsd.api_actual) !== 0;
    const hasMonthSubActual = monthUsd && Number(monthUsd.subscription_actual) !== 0;

    const alerts: OverviewSnapshot['alerts'] = [];
    if (connections.length === 0 && usageSummary.totals.request_count === 0) {
      alerts.push({
        id: 'alert_no_providers',
        severity: 'info',
        title: '尚未接入 AI 平台数据源',
        description:
          '前往「用量分析 → 数据源与连接」可添加 OpenAI / Anthropic / Gemini / DeepSeek / OpenRouter 密钥，或一键扫描本机 Claude Code 真实用量日志，也可导入官方 JSON/CSV。',
        created_at: now,
      });
    }
    for (const q of usageSummary.quotas) {
      if (q.stale) {
        alerts.push({
          id: `alert_quota_stale_${q.id}`,
          severity: 'warning',
          title: `${q.provider} 额度快照已过期`,
          description: `${q.quota_scope} (${q.window_id}) 最近观测超过 6 小时，已暂停耗尽预测。`,
          created_at: q.observed_at,
        });
      } else if (q.percent_used !== null && q.percent_used >= 85) {
        alerts.push({
          id: `alert_quota_high_${q.id}`,
          severity: 'warning',
          title: `${q.provider} 额度接近上限 (${q.percent_used}%)`,
          description: `${q.quota_scope} (${q.window_id}) 剩余 ${q.remaining_value ?? '未知'} ${q.unit}。`,
          created_at: q.observed_at,
        });
      }
    }

    return {
      generated_at: now,
      time_range: effectiveRange,
      timezone: settings.timezone,
      event_cursor: this.storage.getLatestEventSequence(),
      data_generation: this.storage.dataGeneration,
      service: this.getHealth(),
      connections: {
        total: connections.length,
        connected: connections.filter((c) => c.status === 'connected').length,
        degraded: connections.filter((c) => c.status === 'degraded' || c.status === 'needs_auth').length,
        items: connections.map((c) => ({
          id: c.id,
          provider: c.provider,
          source: c.source,
          account_label: c.account_label,
          status: c.status,
          last_sync_at: c.last_sync_at,
        })),
      },
      metrics: {
        today_tokens:
          todaySummary.totals.total_tokens !== null
            ? {
                value: todaySummary.totals.total_tokens,
                unit: 'tokens',
                measurement: todaySummary.totals.measurement,
                coverage: todaySummary.totals.coverage,
                source_label: `${todaySummary.totals.request_count} 条实测记录`,
                as_of: now,
              }
            : {
                value: null,
                unit: 'tokens',
                measurement: 'unknown',
                coverage: 'unknown',
                source_label: '暂无 24h 用量记录',
                reason: '添加数据源同步或导入官方记录后自动更新。',
                as_of: null,
              },
        today_api_cost: hasTodayApiActual
          ? {
              value: Number(todayUsd!.api_actual),
              unit: 'USD',
              measurement: 'reported',
              coverage: 'partial',
              source_label: '已确认 API 账单',
              as_of: now,
            }
          : todayUsd?.estimated_api_cost
            ? {
                value: Number(todayUsd.estimated_api_cost),
                unit: 'USD',
                measurement: 'estimated',
                coverage: 'partial',
                source_label: '按公开价格表估算',
                reason: '尚未入账真实 API 账单，此处为估算值。',
                as_of: now,
              }
            : {
                value: null,
                unit: 'USD',
                measurement: 'unknown',
                coverage: 'unknown',
                source_label: '暂无 API 费用记录',
                reason: '可在「用量分析 → 费用对账」登记或同步。',
                as_of: null,
              },
        monthly_subscription_cost: hasMonthSubActual
          ? {
              value: Number(monthUsd!.subscription_actual),
              unit: 'USD',
              measurement: 'manual',
              coverage: 'partial',
              source_label: '已登记月度订阅',
              as_of: now,
            }
          : {
              value: null,
              unit: 'USD',
              measurement: 'unknown',
              coverage: 'unknown',
              source_label: '尚未登记订阅',
              reason: '订阅费用与 API 按量费用严格分离统计。',
              as_of: null,
            },
        active_agents: {
          value: this.storage.countActiveRuns(),
          unit: 'agents',
          measurement: 'reported',
          coverage: 'complete',
          source_label: '本地 Agent 运行时',
          as_of: now,
        },
        completed_tasks_today: {
          value: this.storage.countTasksCompletedToday(),
          unit: 'tasks',
          measurement: 'reported',
          coverage: 'complete',
          source_label: '本地任务调度器',
          as_of: now,
        },
      },
      daily_trend: usageSummary.daily_trend.map((d) => ({
        date: d.date,
        total_tokens: d.total_tokens,
        request_count: d.request_count,
      })),
      recent_events: this.storage.listRecentEvents(15),
      alerts,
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
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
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

      // ===== V0.2 Usage Intelligence Endpoints =====

      if (method === 'GET' && pathname === '/v1/usage/summary') {
        if (!this.requireScope(client, 'usage.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing usage.read scope', requestId);
          return;
        }
        const settings = this.storage.getSettings();
        const range = (url.searchParams.get('range') as TimeRange | null) ?? settings.dashboard_time_range;
        this.sendJson(res, 200, this.storage.getUsageSummary(range, settings.timezone), requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/usage/telemetry') {
        if (!this.requireScope(client, 'usage.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing usage.read scope', requestId);
          return;
        }
        const settings = this.storage.getSettings();
        const range = (url.searchParams.get('range') as TimeRange | null) ?? settings.dashboard_time_range;
        const provider = url.searchParams.get('provider') ?? 'all';
        this.sendJson(res, 200, this.storage.getTelemetryDashboard(range, provider), requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/usage/import') {
        if (!this.requireScope(client, 'usage.write')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing usage.write scope', requestId);
          return;
        }
        const raw = (await this.readJsonBody(req)) as {
          raw_text?: string;
          provider?: string;
          source?: string;
          records?: unknown[];
        };

        let facts;
        if (Array.isArray(raw.records)) {
          const parsed = raw.records.map((item) => UsageFactInputSchema.safeParse(item));
          const bad = parsed.find((p) => !p.success);
          if (bad && !bad.success) {
            this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid usage record', requestId, false, {
              issues: bad.error.issues,
            });
            return;
          }
          facts = parsed.map((p) => (p as { success: true; data: import('@nexus-ai/contracts').UsageFactInput }).data);
        } else if (typeof raw.raw_text === 'string') {
          facts = parseImportedUsageText(raw.raw_text, {
            connectionId: 'conn_import',
            accountId: 'acct_import',
            provider: raw.provider,
            source: raw.source,
          });
        } else {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Provide either records[] or raw_text', requestId);
          return;
        }

        const result = this.storage.ingestUsageFacts(facts, requestId);
        if (result.event) this.eventBus.publish(result.event);
        this.logger.info('usage', `Imported ${result.inserted} usage records (${result.duplicates} duplicates skipped)`, {
          request_id: requestId,
        });
        this.sendJson(res, 200, { inserted: result.inserted, duplicates: result.duplicates }, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/connections') {
        if (!this.requireScope(client, 'usage.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing usage.read scope', requestId);
          return;
        }
        this.sendJson(res, 200, { items: this.storage.listConnections() }, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/connections/discover-local') {
        if (!this.requireScope(client, 'connections.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing connections.manage scope', requestId);
          return;
        }
        const summary = await this.discoverAndSyncLocalAccounts(client.client_id, requestId);
        this.logger.info('autodiscover', `Local account sync completed: +${summary.inserted_facts} usage facts`, {
          request_id: requestId,
        });
        this.sendJson(res, 200, summary, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/observations') {
        if (!this.requireScope(client, 'observations.submit') && !this.requireScope(client, 'usage.write')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing observations.submit scope', requestId);
          return;
        }
        const raw = (await this.readJsonBody(req)) as {
          page_url?: string;
          provider?: string;
          quota_scope?: string;
          window_id?: string;
          percent_used?: number;
          used_value?: number;
          limit_value?: number;
          unit?: string;
        };
        const host = raw.page_url ? new URL(raw.page_url).hostname : 'browser-page';
        const provider =
          raw.provider ??
          (host.includes('chatgpt') || host.includes('openai')
            ? 'openai'
            : host.includes('claude')
              ? 'anthropic'
              : host.includes('gemini') || host.includes('google')
                ? 'google'
                : host.includes('cursor')
                  ? 'cursor'
                  : 'deepseek');

        const { snapshot, event } = this.storage.recordQuotaSnapshot(
          {
            account_id: `acct_web_${provider}`,
            provider,
            quota_scope: raw.quota_scope || `${host} 网页账号`,
            window_id: raw.window_id || 'web_observed',
            window_type: 'unknown',
            unit: raw.unit || '%',
            limit_value: raw.limit_value ?? (raw.percent_used !== undefined ? 100 : null),
            used_value: raw.used_value ?? raw.percent_used ?? null,
            remaining_value:
              raw.percent_used !== undefined ? Math.max(0, Number((100 - raw.percent_used).toFixed(1))) : null,
            percent_used: raw.percent_used ?? null,
            measurement: 'observed',
            source_label: `浏览器可见页面采集 (${host})`,
          },
          requestId,
        );
        if (event) this.eventBus.publish(event);
        this.sendJson(res, 201, snapshot, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/connections') {
        if (!this.requireScope(client, 'connections.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing connections.manage scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = CreateConnectionInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid connection input', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }

        const data = parsed.data;
        let vaultRef: string | null = null;
        if (data.api_key && data.api_key.trim().length > 0) {
          vaultRef = `conn_key_${crypto.randomBytes(6).toString('hex')}`;
          this.vault.setSecret(vaultRef, data.api_key.trim());
        }

        const adapter = resolveAdapter(data.provider, data.source);
        const probe = await adapter.probe({
          connectionId: 'pending',
          accountId: 'pending',
          provider: data.provider,
          source: data.source,
          endpointUrl: data.endpoint_url ?? null,
          localPath: data.local_path ?? null,
          apiKey: data.api_key?.trim() || null,
        });

        const { connection, event } = this.storage.createConnection({
          provider: data.provider,
          source: data.source,
          accountLabel: data.account_label,
          endpointUrl: data.endpoint_url ?? null,
          localPath: data.local_path ?? null,
          vaultRef,
          status: probe.status,
          capabilities: probe.capabilities,
          lastError: probe.status === 'connected' ? null : probe.detail,
          actorClientId: client.client_id,
          requestId,
        });
        this.eventBus.publish(event);
        this.logger.info('connections', `Added connection ${connection.provider}:${connection.source} (${probe.status})`, {
          request_id: requestId,
        });
        this.sendJson(res, 201, { connection, probe_detail: probe.detail }, requestId);
        return;
      }

      const syncConnMatch = pathname.match(/^\/v1\/connections\/([^/]+)\/sync$/);
      if (method === 'POST' && syncConnMatch) {
        if (!this.requireScope(client, 'connections.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing connections.manage scope', requestId);
          return;
        }
        const conn = this.storage.getConnectionInternal(syncConnMatch[1]!);
        if (!conn) {
          this.sendError(res, 404, 'NOT_FOUND', 'Connection not found', requestId);
          return;
        }
        const apiKey = conn.vault_ref ? this.vault.getSecret(conn.vault_ref) : null;
        const adapter = resolveAdapter(conn.provider, conn.source);
        const ctx = {
          connectionId: conn.id,
          accountId: conn.account_id,
          provider: conn.provider,
          source: conn.source,
          endpointUrl: conn.endpoint_url,
          localPath: conn.local_path,
          apiKey,
        };
        const probe = await adapter.probe(ctx);
        const collected = await adapter.collect(ctx);

        let insertedFacts = 0;
        let duplicateFacts = 0;
        if (collected.usageFacts.length > 0) {
          const resIngest = this.storage.ingestUsageFacts(collected.usageFacts, requestId);
          insertedFacts = resIngest.inserted;
          duplicateFacts = resIngest.duplicates;
          if (resIngest.event) this.eventBus.publish(resIngest.event);
        }
        for (const q of collected.quotas) {
          const { event } = this.storage.recordQuotaSnapshot(q, requestId);
          if (event) this.eventBus.publish(event);
        }

        const now = new Date().toISOString();
        this.storage.updateConnectionStatus(conn.id, {
          status: probe.status,
          capabilities: probe.capabilities,
          lastSyncAt: now,
          lastError: probe.status === 'connected' ? null : probe.detail,
        });

        const doneEvt = this.storage.appendEvent({
          type: 'collection.completed',
          subject: { type: 'connection', id: conn.id },
          correlation_id: requestId,
          payload: {
            provider: conn.provider,
            inserted_facts: insertedFacts,
            duplicate_facts: duplicateFacts,
            quotas_updated: collected.quotas.length,
          },
        });
        this.eventBus.publish(doneEvt);
        this.logger.info('sync', `${conn.provider}:${conn.source} — ${collected.detail}`, { request_id: requestId });
        this.sendJson(
          res,
          200,
          {
            status: probe.status,
            inserted_facts: insertedFacts,
            duplicate_facts: duplicateFacts,
            quotas_updated: collected.quotas.length,
            detail: collected.detail,
          },
          requestId,
        );
        return;
      }

      const deleteConnMatch = pathname.match(/^\/v1\/connections\/([^/]+)$/);
      if (method === 'DELETE' && deleteConnMatch) {
        if (!this.requireScope(client, 'connections.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing connections.manage scope', requestId);
          return;
        }
        const del = this.storage.deleteConnection(deleteConnMatch[1]!, client.client_id, requestId);
        if (!del) {
          this.sendError(res, 404, 'NOT_FOUND', 'Connection not found', requestId);
          return;
        }
        if (del.vaultRef) {
          this.vault.deleteSecret(del.vaultRef);
        }
        this.eventBus.publish(del.event);
        this.sendJson(res, 200, { deleted: true }, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/charges') {
        if (!this.requireScope(client, 'usage.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing usage.read scope', requestId);
          return;
        }
        this.sendJson(res, 200, { items: this.storage.listCharges(100) }, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/charges') {
        if (!this.requireScope(client, 'usage.write')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing usage.write scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = CreateChargeInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid charge record', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }
        const { charge, inserted, event } = this.storage.recordCharge(parsed.data, client.client_id, requestId);
        if (event) this.eventBus.publish(event);
        this.sendJson(res, inserted ? 201 : 200, { charge, inserted }, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/quotas') {
        if (!this.requireScope(client, 'usage.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing usage.read scope', requestId);
          return;
        }
        this.sendJson(res, 200, { items: this.storage.listLatestQuotas() }, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/quotas') {
        if (!this.requireScope(client, 'usage.write')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing usage.write scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = CreateQuotaSnapshotInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid quota snapshot', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }
        const { snapshot, event } = this.storage.recordQuotaSnapshot(parsed.data, requestId);
        if (event) this.eventBus.publish(event);
        this.sendJson(res, 201, snapshot, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/prices') {
        if (!this.requireScope(client, 'usage.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing usage.read scope', requestId);
          return;
        }
        this.sendJson(res, 200, { items: this.storage.listPrices() }, requestId);
        return;
      }

      // ===== V0.3 Agent Management Endpoints =====

      if (method === 'GET' && pathname === '/v1/agents') {
        if (!this.requireScope(client, 'agents.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing agents.read scope', requestId);
          return;
        }
        let items = this.storage.listAgents();
        if (items.length === 0) {
          items = this.runtime.discoverBuiltinAgents();
        }
        this.sendJson(res, 200, { items }, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/agents/discover') {
        if (!this.requireScope(client, 'agents.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing agents.manage scope', requestId);
          return;
        }
        this.runtime.discoverBuiltinAgents();
        // Also re-probe any custom registered agents
        const now = new Date().toISOString();
        for (const ag of this.storage.listAgents()) {
          if (ag.driver_type === 'custom-cli') {
            const p = probeAgentExecutable(ag.executable);
            const { event } = this.storage.upsertAgent({
              id: ag.id,
              name: ag.name,
              driverType: ag.driver_type,
              executable: ag.executable,
              resolvedPath: p.resolvedPath,
              argsTemplate: ag.args_template,
              version: p.version,
              workingDir: ag.working_dir,
              status: p.status,
              capabilities: p.capabilities,
              requireApproval: ag.require_approval,
              lastProbedAt: now,
              lastError: p.error,
            });
            this.eventBus.publish(event);
          }
        }
        this.sendJson(res, 200, { items: this.storage.listAgents() }, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/agents') {
        if (!this.requireScope(client, 'agents.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing agents.manage scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = CreateAgentInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid agent payload', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }
        const d = parsed.data;
        const probe = probeAgentExecutable(d.executable);
        const { agent, event } = this.storage.upsertAgent({
          name: d.name,
          driverType: d.driver_type,
          executable: d.executable,
          resolvedPath: probe.resolvedPath,
          argsTemplate: d.args_template,
          version: probe.version,
          workingDir: d.working_dir,
          status: probe.status,
          capabilities: probe.capabilities,
          requireApproval: d.require_approval,
          lastProbedAt: new Date().toISOString(),
          lastError: probe.error,
        });
        this.eventBus.publish(event);
        this.logger.info('agents', `Registered agent ${agent.name} (${agent.status})`, { request_id: requestId });
        this.sendJson(res, 201, agent, requestId);
        return;
      }

      const deleteAgentMatch = pathname.match(/^\/v1\/agents\/([^/]+)$/);
      if (method === 'DELETE' && deleteAgentMatch) {
        if (!this.requireScope(client, 'agents.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing agents.manage scope', requestId);
          return;
        }
        const ok = this.storage.deleteAgent(deleteAgentMatch[1]!);
        if (!ok) {
          this.sendError(res, 404, 'NOT_FOUND', 'Agent not found', requestId);
          return;
        }
        this.sendJson(res, 200, { deleted: true }, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/tasks') {
        if (!this.requireScope(client, 'tasks.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing tasks.read scope', requestId);
          return;
        }
        this.sendJson(res, 200, { items: this.storage.listTasks() }, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/tasks') {
        if (!this.requireScope(client, 'tasks.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing tasks.manage scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = CreateTaskInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid task input', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }
        try {
          const d = parsed.data;
          const result = this.storage.createTask({
            title: d.title,
            goal: d.goal,
            agentId: d.agent_id,
            workingDir: d.working_dir,
            priority: d.priority,
            requireApproval: d.require_approval,
            dependsOn: d.depends_on,
            workspaceId: d.workspace_id ?? null,
            contextManifestId: d.context_manifest_id ?? null,
            autoQueue: d.auto_queue,
          });
          for (const ev of result.events) this.eventBus.publish(ev);
          this.sendJson(res, 201, result, requestId);
        } catch (err) {
          const code = ((err as Error & { code?: ErrorCode }).code ?? 'VALIDATION_ERROR') as ErrorCode;
          const status = code === 'NOT_FOUND' ? 404 : 422;
          this.sendError(res, status, code, err instanceof Error ? err.message : 'Task creation failed', requestId);
        }
        return;
      }

      if (method === 'POST' && pathname === '/v1/tasks/pipeline') {
        if (!this.requireScope(client, 'tasks.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing tasks.manage scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = CreatePipelineInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid pipeline input', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }
        const createdTasks = [];
        let prevTaskId: string | null = null;
        for (let i = 0; i < parsed.data.stages.length; i++) {
          const stage = parsed.data.stages[i]!;
          const goal = `项目总目标：${parsed.data.project_goal}\n\n当前阶段职责（Stage ${i + 1} - ${stage.title}）：\n${stage.role_prompt}`;
          const resStage = this.storage.createTask({
            title: `[阶段 ${i + 1}] ${stage.title}`,
            goal,
            agentId: stage.agent_id,
            workingDir: parsed.data.working_dir,
            priority: 'high',
            requireApproval: stage.require_approval,
            dependsOn: prevTaskId ? [prevTaskId] : [],
            autoQueue: true,
          });
          for (const ev of resStage.events) this.eventBus.publish(ev);
          createdTasks.push(resStage.task);
          prevTaskId = resStage.task.id;
        }
        this.sendJson(res, 201, { tasks: createdTasks }, requestId);
        return;
      }

      const patchTaskMatch = pathname.match(/^\/v1\/tasks\/([^/]+)$/);
      if (method === 'PATCH' && patchTaskMatch) {
        if (!this.requireScope(client, 'tasks.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing tasks.manage scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = UpdateTaskInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid task update', requestId);
          return;
        }
        try {
          const result = this.storage.updateTask(patchTaskMatch[1]!, {
            title: parsed.data.title,
            goal: parsed.data.goal,
            workingDir: parsed.data.working_dir,
            priority: parsed.data.priority,
          });
          for (const ev of result.events) this.eventBus.publish(ev);
          this.sendJson(res, 200, result, requestId);
        } catch (err) {
          const code = ((err as Error & { code?: ErrorCode }).code ?? 'VALIDATION_ERROR') as ErrorCode;
          this.sendError(res, code === 'NOT_FOUND' ? 404 : 409, code, err instanceof Error ? err.message : 'Update failed', requestId);
        }
        return;
      }

      const startTaskMatch = pathname.match(/^\/v1\/tasks\/([^/]+)\/start$/);
      if (method === 'POST' && startTaskMatch) {
        if (!this.requireScope(client, 'tasks.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing tasks.manage scope', requestId);
          return;
        }
        try {
          const run = this.runtime.startTaskExecution(startTaskMatch[1]!);
          this.sendJson(res, 202, { run }, requestId);
        } catch (err) {
          const extraEvents = (err as Error & { events?: EventEnvelope[] }).events ?? [];
          for (const ev of extraEvents) this.eventBus.publish(ev);
          const code = ((err as Error & { code?: ErrorCode }).code ?? 'VALIDATION_ERROR') as ErrorCode;
          const status = code === 'FORBIDDEN' ? 403 : code === 'NOT_FOUND' ? 404 : code === 'VERSION_CONFLICT' ? 409 : 422;
          this.sendError(res, status, code, err instanceof Error ? err.message : 'Cannot start task', requestId);
        }
        return;
      }

      if (method === 'GET' && pathname === '/v1/approvals') {
        if (!this.requireScope(client, 'tasks.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing tasks.read scope', requestId);
          return;
        }
        this.sendJson(res, 200, { items: this.storage.listApprovals() }, requestId);
        return;
      }

      const approvalDecisionMatch = pathname.match(/^\/v1\/approvals\/([^/]+)\/decision$/);
      if (method === 'POST' && approvalDecisionMatch) {
        if (!this.requireScope(client, 'tasks.manage') || client.kind !== 'desktop') {
          this.sendError(res, 403, 'FORBIDDEN', 'Only interactive desktop client can decide approvals', requestId);
          return;
        }
        const raw = (await this.readJsonBody(req)) as { decision?: 'approve' | 'reject'; auto_start?: boolean };
        if (raw.decision !== 'approve' && raw.decision !== 'reject') {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'decision must be approve or reject', requestId);
          return;
        }
        const result = this.storage.decideApproval(approvalDecisionMatch[1]!, raw.decision, client.client_id, requestId);
        if (!result) {
          this.sendError(res, 409, 'VERSION_CONFLICT', 'Approval not pending or invalidated by task modification', requestId);
          return;
        }
        for (const ev of result.events) this.eventBus.publish(ev);

        let startedRun = null;
        if (raw.decision === 'approve' && raw.auto_start !== false) {
          try {
            startedRun = this.runtime.startTaskExecution(result.task.id);
          } catch {
            // If agent binary is missing or upstream blocked, task stays queued cleanly
          }
        }
        this.sendJson(res, 200, { approval: result.approval, task: this.storage.getTask(result.task.id), run: startedRun }, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/runs') {
        if (!this.requireScope(client, 'tasks.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing tasks.read scope', requestId);
          return;
        }
        this.sendJson(res, 200, { items: this.storage.listRuns(80) }, requestId);
        return;
      }

      const runLogsMatch = pathname.match(/^\/v1\/runs\/([^/]+)\/logs$/);
      if (method === 'GET' && runLogsMatch) {
        if (!this.requireScope(client, 'tasks.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing tasks.read scope', requestId);
          return;
        }
        const after = Number(url.searchParams.get('after') ?? '0');
        this.sendJson(res, 200, { items: this.storage.listRunLogs(runLogsMatch[1]!, after, 400) }, requestId);
        return;
      }

      const runCancelMatch = pathname.match(/^\/v1\/runs\/([^/]+)\/cancel$/);
      if (method === 'POST' && runCancelMatch) {
        if (!this.requireScope(client, 'tasks.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing tasks.manage scope', requestId);
          return;
        }
        const ok = this.runtime.cancelRun(runCancelMatch[1]!);
        this.sendJson(res, 200, { cancel_requested: ok }, requestId);
        return;
      }

      const runPauseMatch = pathname.match(/^\/v1\/runs\/([^/]+)\/pause$/);
      if (method === 'POST' && runPauseMatch) {
        if (!this.requireScope(client, 'tasks.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing tasks.manage scope', requestId);
          return;
        }
        try {
          this.runtime.pauseRun(runPauseMatch[1]!);
        } catch (err) {
          this.sendError(res, 422, 'VALIDATION_ERROR', err instanceof Error ? err.message : 'Pause unsupported', requestId);
        }
        return;
      }

      const runReconcileMatch = pathname.match(/^\/v1\/runs\/([^/]+)\/reconcile$/);
      if (method === 'POST' && runReconcileMatch) {
        if (!this.requireScope(client, 'tasks.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing tasks.manage scope', requestId);
          return;
        }
        const raw = (await this.readJsonBody(req)) as { resolution?: 'failed' | 'cancelled' };
        const resolution = raw.resolution === 'cancelled' ? 'cancelled' : 'failed';
        const resolved = this.storage.resolveReconcilingRun(runReconcileMatch[1]!, resolution);
        if (!resolved) {
          this.sendError(res, 404, 'NOT_FOUND', 'Run not in reconciling state', requestId);
          return;
        }
        for (const ev of resolved.events) this.eventBus.publish(ev);
        this.sendJson(res, 200, { run: resolved.run }, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/artifacts') {
        if (!this.requireScope(client, 'tasks.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing tasks.read scope', requestId);
          return;
        }
        const taskId = url.searchParams.get('taskId') ?? undefined;
        this.sendJson(res, 200, { items: this.storage.listArtifacts(taskId) }, requestId);
        return;
      }

      // ===== V0.4 Model Center & Prompt Center Endpoints =====

      if (method === 'GET' && pathname === '/v1/models') {
        if (!this.requireScope(client, 'models.read') && !this.requireScope(client, 'usage.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing models.read scope', requestId);
          return;
        }
        this.sendJson(
          res,
          200,
          {
            items: this.storage.listModelsCatalog(),
            bindings: this.storage.getTaskModelBindings(),
          },
          requestId,
        );
        return;
      }

      if (method === 'POST' && pathname === '/v1/models') {
        if (!this.requireScope(client, 'models.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing models.manage scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = UpsertModelInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid model input', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }
        const { model, event } = this.storage.upsertModelCatalog(parsed.data);
        this.eventBus.publish(event);
        this.sendJson(res, 201, model, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/models/recommend') {
        if (!this.requireScope(client, 'models.read') && !this.requireScope(client, 'usage.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing models.read scope', requestId);
          return;
        }
        const scenarioRaw = url.searchParams.get('scenario') ?? 'coding';
        const parsedScenario = ModelTaskScenarioSchema.safeParse(scenarioRaw);
        if (!parsedScenario.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid scenario', requestId);
          return;
        }
        const maxPriceParam = url.searchParams.get('maxInputPer1m');
        const maxPrice = maxPriceParam ? Number(maxPriceParam) : undefined;
        this.sendJson(
          res,
          200,
          {
            scenario: parsedScenario.data,
            advisory_only: true,
            items: this.storage.recommendModelsForScenario(parsedScenario.data, maxPrice),
          },
          requestId,
        );
        return;
      }

      if (method === 'POST' && pathname === '/v1/models/bindings') {
        if (!this.requireScope(client, 'models.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing models.manage scope', requestId);
          return;
        }
        const raw = (await this.readJsonBody(req)) as { scenario?: string; model_catalog_id?: string };
        const parsedScenario = ModelTaskScenarioSchema.safeParse(raw.scenario);
        if (!parsedScenario.success || !raw.model_catalog_id) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid scenario or model_catalog_id', requestId);
          return;
        }
        const bindings = this.storage.setTaskModelBinding(parsedScenario.data, raw.model_catalog_id);
        this.sendJson(res, 200, { bindings }, requestId);
        return;
      }

      const deleteModelMatch = pathname.match(/^\/v1\/models\/([^/]+)$/);
      if (method === 'DELETE' && deleteModelMatch) {
        if (!this.requireScope(client, 'models.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing models.manage scope', requestId);
          return;
        }
        const ok = this.storage.deleteCustomModel(deleteModelMatch[1]!);
        if (!ok) {
          this.sendError(res, 404, 'NOT_FOUND', 'Custom model not found (built-in models cannot be deleted)', requestId);
          return;
        }
        this.sendJson(res, 200, { deleted: true }, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/prompts') {
        if (!this.requireScope(client, 'prompts.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing prompts.read scope', requestId);
          return;
        }
        // Server-enforced privacy: browser extensions ONLY receive explicitly shared prompts
        const sharedOnly = client.kind === 'extension' || url.searchParams.get('shared_only') === 'true';
        const category = url.searchParams.get('category') ?? undefined;
        const query = url.searchParams.get('q') ?? undefined;
        this.sendJson(res, 200, { items: this.storage.listPrompts({ sharedOnly, category, query }) }, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/prompts') {
        if (!this.requireScope(client, 'prompts.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing prompts.manage scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = CreatePromptInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid prompt input', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }
        const { prompt, event } = this.storage.createPrompt(parsed.data);
        this.eventBus.publish(event);
        this.sendJson(res, 201, prompt, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/prompts/optimize') {
        if (!this.requireScope(client, 'prompts.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing prompts.manage scope', requestId);
          return;
        }
        const raw = (await this.readJsonBody(req)) as {
          draft?: string;
          target_model_family?: 'general' | 'claude' | 'gpt' | 'gemini' | 'reasoning';
        };
        if (!raw.draft || !raw.draft.trim()) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'draft is required', requestId);
          return;
        }
        const result = optimizePromptLocally(raw.draft, raw.target_model_family ?? 'general');
        this.sendJson(res, 200, { ...result, mode: 'local_deterministic' }, requestId);
        return;
      }

      const promptVersionsMatch = pathname.match(/^\/v1\/prompts\/([^/]+)\/versions$/);
      if (method === 'GET' && promptVersionsMatch) {
        if (!this.requireScope(client, 'prompts.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing prompts.read scope', requestId);
          return;
        }
        const prompt = this.storage.getPrompt(promptVersionsMatch[1]!);
        if (!prompt || (client.kind === 'extension' && !prompt.shared_with_extension)) {
          this.sendError(res, 404, 'NOT_FOUND', 'Prompt not found', requestId);
          return;
        }
        this.sendJson(res, 200, { items: this.storage.listPromptVersions(prompt.id) }, requestId);
        return;
      }

      const promptRenderMatch = pathname.match(/^\/v1\/prompts\/([^/]+)\/render$/);
      if (method === 'POST' && promptRenderMatch) {
        if (!this.requireScope(client, 'prompts.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing prompts.read scope', requestId);
          return;
        }
        const prompt = this.storage.getPrompt(promptRenderMatch[1]!);
        if (!prompt || (client.kind === 'extension' && !prompt.shared_with_extension)) {
          this.sendError(res, 404, 'NOT_FOUND', 'Prompt not found', requestId);
          return;
        }
        const raw = (await this.readJsonBody(req)) as { values?: Record<string, string> };
        const rendered = renderPromptVariables(prompt.content, raw.values ?? {});
        // Increment usage count ONLY; never persist sensitive user variable values!
        this.storage.recordPromptUse(prompt.id);
        this.sendJson(res, 200, { prompt_id: prompt.id, version: prompt.latest_version, rendered }, requestId);
        return;
      }

      const patchPromptMatch = pathname.match(/^\/v1\/prompts\/([^/]+)$/);
      if (method === 'PATCH' && patchPromptMatch) {
        if (!this.requireScope(client, 'prompts.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing prompts.manage scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = UpdatePromptInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid prompt update', requestId);
          return;
        }
        const updated = this.storage.updatePrompt(patchPromptMatch[1]!, parsed.data);
        if (!updated) {
          this.sendError(res, 404, 'NOT_FOUND', 'Prompt not found', requestId);
          return;
        }
        this.eventBus.publish(updated.event);
        this.sendJson(res, 200, updated.prompt, requestId);
        return;
      }

      if (method === 'DELETE' && patchPromptMatch) {
        if (!this.requireScope(client, 'prompts.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing prompts.manage scope', requestId);
          return;
        }
        const ok = this.storage.deletePrompt(patchPromptMatch[1]!);
        if (!ok) {
          this.sendError(res, 404, 'NOT_FOUND', 'Prompt not found', requestId);
          return;
        }
        this.sendJson(res, 200, { deleted: true }, requestId);
        return;
      }

      // ===== V0.5 Workspaces, Context Manifests, Automations & Notifications =====

      if (method === 'GET' && pathname === '/v1/workspaces') {
        if (!this.requireScope(client, 'workspaces.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing workspaces.read scope', requestId);
          return;
        }
        this.sendJson(res, 200, { items: this.storage.listWorkspaces() }, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/workspaces') {
        if (!this.requireScope(client, 'workspaces.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing workspaces.manage scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = CreateWorkspaceInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid workspace input', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }
        try {
          const created = this.storage.createWorkspace(parsed.data, client.client_id, requestId);
          this.eventBus.publish(created.event);
          this.logger.info('workspaces', `Linked workspace ${created.workspace.name} (${created.workspace.root_path})`, {
            request_id: requestId,
          });
          this.sendJson(
            res,
            201,
            { workspace: created.workspace, scaffolded_docs: created.scaffolded_docs },
            requestId,
          );
        } catch (err) {
          const code = ((err as Error & { code?: ErrorCode }).code ?? 'VALIDATION_ERROR') as ErrorCode;
          this.sendError(res, 422, code, err instanceof Error ? err.message : 'Workspace link failed', requestId);
        }
        return;
      }

      const wsIndexMatch = pathname.match(/^\/v1\/workspaces\/([^/]+)\/index$/);
      if (method === 'POST' && wsIndexMatch) {
        if (!this.requireScope(client, 'workspaces.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing workspaces.manage scope', requestId);
          return;
        }
        try {
          const indexed = this.storage.indexWorkspace(wsIndexMatch[1]!);
          this.eventBus.publish(indexed.event);
          this.sendJson(res, 200, { workspace: indexed.workspace, documents: indexed.documents }, requestId);
        } catch (err) {
          const code = ((err as Error & { code?: ErrorCode }).code ?? 'VALIDATION_ERROR') as ErrorCode;
          this.sendError(res, code === 'NOT_FOUND' ? 404 : 422, code, err instanceof Error ? err.message : 'Index failed', requestId);
        }
        return;
      }

      const wsScaffoldMatch = pathname.match(/^\/v1\/workspaces\/([^/]+)\/scaffold$/);
      if (method === 'POST' && wsScaffoldMatch) {
        if (!this.requireScope(client, 'workspaces.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing workspaces.manage scope', requestId);
          return;
        }
        try {
          const resScaf = this.storage.scaffoldWorkspaceDocs(wsScaffoldMatch[1]!, client.client_id, requestId);
          this.eventBus.publish(resScaf.event);
          this.sendJson(
            res,
            200,
            { created_files: resScaf.created_files, workspace: resScaf.workspace, documents: resScaf.documents },
            requestId,
          );
        } catch (err) {
          const code = ((err as Error & { code?: ErrorCode }).code ?? 'VALIDATION_ERROR') as ErrorCode;
          this.sendError(res, code === 'NOT_FOUND' ? 404 : 422, code, err instanceof Error ? err.message : 'Scaffold failed', requestId);
        }
        return;
      }

      const wsManifestMatch = pathname.match(/^\/v1\/workspaces\/([^/]+)\/manifests$/);
      if (method === 'POST' && wsManifestMatch) {
        if (!this.requireScope(client, 'workspaces.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing workspaces.manage scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = CreateContextManifestInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid manifest input', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }
        try {
          const created = this.storage.createContextManifest(wsManifestMatch[1]!, parsed.data);
          this.eventBus.publish(created.event);
          this.sendJson(res, 201, created.manifest, requestId);
        } catch (err) {
          const code = ((err as Error & { code?: ErrorCode }).code ?? 'VALIDATION_ERROR') as ErrorCode;
          this.sendError(res, code === 'NOT_FOUND' ? 404 : 422, code, err instanceof Error ? err.message : 'Manifest build failed', requestId);
        }
        return;
      }

      const wsDetailMatch = pathname.match(/^\/v1\/workspaces\/([^/]+)$/);
      if (method === 'GET' && wsDetailMatch) {
        if (!this.requireScope(client, 'workspaces.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing workspaces.read scope', requestId);
          return;
        }
        const detail = this.storage.getWorkspaceDetail(wsDetailMatch[1]!);
        if (!detail) {
          this.sendError(res, 404, 'NOT_FOUND', 'Workspace not found', requestId);
          return;
        }
        this.sendJson(res, 200, detail, requestId);
        return;
      }

      if (method === 'DELETE' && wsDetailMatch) {
        if (!this.requireScope(client, 'workspaces.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing workspaces.manage scope', requestId);
          return;
        }
        const removed = this.storage.removeWorkspace(wsDetailMatch[1]!, client.client_id, requestId);
        if (!removed) {
          this.sendError(res, 404, 'NOT_FOUND', 'Workspace not found', requestId);
          return;
        }
        this.eventBus.publish(removed.event);
        this.logger.info('workspaces', `Unlinked workspace (${removed.root_path}) without deleting project files`, {
          request_id: requestId,
        });
        this.sendJson(res, 200, { unlinked: true, disk_files_deleted: false, root_path: removed.root_path }, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/automations/rules') {
        if (!this.requireScope(client, 'automations.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing automations.read scope', requestId);
          return;
        }
        this.sendJson(res, 200, { items: this.storage.listAutomationRules() }, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/automations/rules') {
        if (!this.requireScope(client, 'automations.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing automations.manage scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = CreateAutomationRuleInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid automation rule input', requestId, false, {
            issues: parsed.error.issues,
          });
          return;
        }
        const rule = this.storage.createAutomationRule(parsed.data);
        this.sendJson(res, 201, rule, requestId);
        return;
      }

      if (method === 'POST' && pathname === '/v1/automations/evaluate') {
        if (!this.requireScope(client, 'automations.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing automations.manage scope', requestId);
          return;
        }
        const raw = (await this.readJsonBody(req).catch(() => ({}))) as { now_iso?: string };
        const evalNow = raw.now_iso ? new Date(raw.now_iso) : new Date();
        const { runs, events } = this.storage.evaluateDueSchedules(evalNow);
        for (const ev of events) this.eventBus.publish(ev);
        this.sendJson(res, 200, { evaluated_at: evalNow.toISOString(), runs }, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/automations/runs') {
        if (!this.requireScope(client, 'automations.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing automations.read scope', requestId);
          return;
        }
        this.sendJson(res, 200, { items: this.storage.listAutomationRuns(60) }, requestId);
        return;
      }

      const runRuleMatch = pathname.match(/^\/v1\/automations\/rules\/([^/]+)\/run$/);
      if (method === 'POST' && runRuleMatch) {
        if (!this.requireScope(client, 'automations.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing automations.manage scope', requestId);
          return;
        }
        try {
          const result = this.storage.executeAutomationRule(runRuleMatch[1]!, { triggerSource: 'manual' });
          for (const ev of result.events) this.eventBus.publish(ev);
          this.sendJson(res, 200, { run: result.run, notification: result.notification ?? null }, requestId);
        } catch (err) {
          const code = ((err as Error & { code?: ErrorCode }).code ?? 'VALIDATION_ERROR') as ErrorCode;
          this.sendError(res, code === 'NOT_FOUND' ? 404 : 422, code, err instanceof Error ? err.message : 'Run failed', requestId);
        }
        return;
      }

      const ruleIdMatch = pathname.match(/^\/v1\/automations\/rules\/([^/]+)$/);
      if (method === 'PATCH' && ruleIdMatch) {
        if (!this.requireScope(client, 'automations.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing automations.manage scope', requestId);
          return;
        }
        const raw = await this.readJsonBody(req);
        const parsed = UpdateAutomationRuleInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', 'Invalid rule update', requestId);
          return;
        }
        const updated = this.storage.updateAutomationRule(ruleIdMatch[1]!, parsed.data);
        if (!updated) {
          this.sendError(res, 404, 'NOT_FOUND', 'Automation rule not found', requestId);
          return;
        }
        this.sendJson(res, 200, updated, requestId);
        return;
      }

      if (method === 'DELETE' && ruleIdMatch) {
        if (!this.requireScope(client, 'automations.manage')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing automations.manage scope', requestId);
          return;
        }
        const ok = this.storage.deleteAutomationRule(ruleIdMatch[1]!);
        if (!ok) {
          this.sendError(res, 404, 'NOT_FOUND', 'Automation rule not found', requestId);
          return;
        }
        this.sendJson(res, 200, { deleted: true }, requestId);
        return;
      }

      if (method === 'GET' && pathname === '/v1/notifications') {
        if (!this.requireScope(client, 'notifications.read') && !this.requireScope(client, 'overview.read')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing notifications.read scope', requestId);
          return;
        }
        const unreadOnly = url.searchParams.get('unread_only') === 'true';
        this.sendJson(
          res,
          200,
          {
            items: this.storage.listNotifications({ unreadOnly, limit: 60 }),
            unread_count: this.storage.getUnreadNotificationCount(),
          },
          requestId,
        );
        return;
      }

      if (method === 'POST' && pathname === '/v1/notifications/read-all') {
        if (!this.requireScope(client, 'notifications.manage') && !this.requireScope(client, 'settings.write')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing notifications.manage scope', requestId);
          return;
        }
        const marked = this.storage.markAllNotificationsRead();
        this.sendJson(res, 200, { marked_read: marked }, requestId);
        return;
      }

      const notifReadMatch = pathname.match(/^\/v1\/notifications\/([^/]+)\/read$/);
      if (method === 'POST' && notifReadMatch) {
        if (!this.requireScope(client, 'notifications.manage') && !this.requireScope(client, 'settings.write')) {
          this.sendError(res, 403, 'FORBIDDEN', 'Missing notifications.manage scope', requestId);
          return;
        }
        const ok = this.storage.markNotificationRead(notifReadMatch[1]!);
        if (!ok) {
          this.sendError(res, 404, 'NOT_FOUND', 'Notification not found', requestId);
          return;
        }
        this.sendJson(res, 200, { read: true }, requestId);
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

      if (method === 'POST' && ['/v1/export', '/v1/import', '/v1/cleanup'].includes(pathname)) {
        const scope = pathname === '/v1/export' ? 'settings.read'
          : pathname === '/v1/import' ? 'configuration.import' : 'maintenance.cleanup';
        if (client.client_id !== 'cli_desktop_primary' || client.kind !== 'desktop' || !this.requireScope(client, scope)) {
          this.sendError(res, 403, 'FORBIDDEN', 'Desktop permission required', requestId);
          return;
        }
        if (pathname === '/v1/export') {
          const snapshot = ConfigurationSchema.safeParse({
            format_version: 1,
            exported_at: new Date().toISOString(),
            app_version: APP_VERSION,
            schema_version: this.storage.getSchemaVersion(),
            ...this.storage.exportConfiguration(),
          });
          if (!snapshot.success || Buffer.byteLength(JSON.stringify(snapshot.data)) > CONFIG_MAX_BYTES) {
            this.sendError(res, 422, 'VALIDATION_ERROR', 'Check configuration for invalid fields, credentials or excessive size', requestId);
            return;
          }
          this.sendJson(res, 200, snapshot.data, requestId);
          return;
        }

        const importing = pathname === '/v1/import';
        const raw = await this.readJsonBody(req, importing ? CONFIG_MAX_BYTES : 1024);
        const parsed = importing ? ImportConfigurationSchema.safeParse(raw) : CleanupInputSchema.safeParse(raw);
        if (!parsed.success) {
          this.sendError(res, 422, 'VALIDATION_ERROR', importing
            ? 'Invalid or unsafe Nexus configuration' : 'Explicit cleanup confirmation required', requestId);
          return;
        }
        const key = req.headers['idempotency-key']?.toString();
        const route = 'POST:' + pathname;
        const hash = crypto.createHash('sha256').update(JSON.stringify(parsed.data)).digest('hex');
        if (key) {
          const previous = this.storage.checkIdempotency(client.client_id, route, key, hash);
          if (previous.hit === 'conflict') {
            this.sendError(res, 409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key reused with different body', requestId);
            return;
          }
          if (previous.hit === 'replay') {
            this.sendJson(res, previous.statusCode, previous.body, requestId);
            return;
          }
        }

        const { summary, events } = this.storage.inTransaction(() => {
          const result = 'format_version' in parsed.data
            ? this.storage.importConfiguration(parsed.data, client.client_id, requestId)
            : this.storage.cleanupHistory(client.client_id, requestId);
          if (key) this.storage.saveIdempotency(client.client_id, route, key, hash, 200, result.summary);
          return result;
        });
        if (importing) this.logger.setRedactEnabled(this.storage.getSettings().privacy_redact_logs);
        for (const event of events) this.eventBus.publish(event);
        this.sendJson(res, 200, summary, requestId);
        return;
      }

      this.sendError(res, 404, 'NOT_FOUND', `Route ${method} ${pathname} not found`, requestId);
    } catch (err) {
      if (err instanceof SyntaxError || (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE')) {
        this.sendError(res, err instanceof SyntaxError ? 400 : 413, 'VALIDATION_ERROR', 'Malformed or oversized JSON', requestId);
        return;
      }
      if (err instanceof Error && err.message === 'CONFIGURATION_CONFLICT') {
        this.sendError(res, 409, 'VERSION_CONFLICT', 'Conflicting configuration identities. No changes applied.', requestId);
        return;
      }
      this.logger.error('http', 'Unhandled request error', {
        request_id: requestId,
        meta: { method, pathname, error: err instanceof Error ? err.message : String(err) },
      });
      this.sendError(res, 500, 'INTERNAL_ERROR', 'Internal service error', requestId, true);
    }
  }
}
