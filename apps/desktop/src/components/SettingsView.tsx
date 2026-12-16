import React, { useEffect, useState } from 'react';
import {
  Check,
  Chrome,
  DatabaseBackup,
  Download,
  Upload,
  Globe,
  KeyRound,
  Moon,
  RefreshCw,
  Shield,
  Sun,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ClientRecord,
  Locale,
  LogEntry,
  PairingRequestRecord,
  ServiceHealth,
  Settings,
  Theme,
} from '@nexus-ai/contracts';
import { CONFIG_MAX_BYTES } from '@nexus-ai/contracts/ui';
import { getNexusApi } from '../lib/api';

interface SettingsViewProps {
  settings: Settings;
  serviceHealth: ServiceHealth | null;
  onRefresh: () => Promise<void>;
  onUpdateSettings: (patch: Partial<Settings>) => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  serviceHealth,
  onRefresh,
  onUpdateSettings,
  onToast,
}) => {
  const api = getNexusApi();
  const locale: Locale = settings.locale;

  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [pairings, setPairings] = useState<PairingRequestRecord[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [busy, setBusy] = useState(false);

  const loadDiagnostics = async () => {
    try {
      const [cRes, lRes] = await Promise.all([api.listClients(), api.listLogs(60)]);
      setClients(cRes.clients);
      setPairings(cRes.pairing_requests);
      setLogs(lRes.items);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load diagnostics', 'error');
    }
  };

  useEffect(() => {
    void loadDiagnostics();
    return api.onEvent((message) => {
      if (message.data?.type === 'pairing.requested') void loadDiagnostics();
    });
  }, [api]);

  const zh = locale === 'zh-CN';
  const [pending, setPending] = useState<File | 'cleanup' | null>(null);
  const [result, setResult] = useState('');
  const confirmation = React.useRef<HTMLDialogElement>(null);

  const confirmAction = (action: File | 'cleanup') => {
    setPending(action);
    setResult('');
    confirmation.current?.showModal();
  };

  const handleConfirmed = async () => {
    if (!pending || busy) return;
    confirmation.current?.close();
    setBusy(true);
    try {
      if (pending === 'cleanup') {
        const { read_notifications_deleted: n, run_logs_deleted: l } = await api.cleanupHistory({ confirm: true });
        setResult(zh ? `已清理 ${n} 条已读通知、${l} 条过期运行日志。` : `Removed ${n} read notifications and ${l} old log entries.`);
      } else {
        if (pending.size > CONFIG_MAX_BYTES) throw new Error(zh ? '文件超过 8 MiB 限制。' : 'File exceeds 8 MiB.');
        const data: unknown = JSON.parse(await pending.text());
        const { settings_changed: s, models_changed: m, prompts_changed: p, rules_changed: r } = await api.importData(data);
        setResult(zh
          ? `恢复完成。设置${s ? '已更新' : '无变化'}，更新了 ${m} 个模型、${p} 个提示词和 ${r} 条规则。`
          : `Restored. Settings ${s ? 'updated' : 'unchanged'}. Changed ${m} models, ${p} prompts and ${r} rules.`);
      }
      await onRefresh();
    } catch (err) {
      let message = err instanceof Error ? err.message : 'Operation failed';
      if (err instanceof SyntaxError) message = zh ? '文件不是有效的 JSON。' : 'Invalid JSON file.';
      else if (zh && message.includes('Invalid or unsafe')) message = '格式不支持或检测到疑似凭据，未导入任何配置。';
      else if (zh && message.includes('Conflicting configuration')) message = '配置标识冲突，已取消全部更改。';
      onToast(message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleBackup = async () => {
    setBusy(true);
    try {
      const res = await api.createBackup();
      onToast(
        locale === 'zh-CN'
          ? `SQLite 在线备份已创建（${(res.size_bytes / 1024).toFixed(1)} KB）`
          : `SQLite online backup created (${(res.size_bytes / 1024).toFixed(1)} KB)`,
        'success',
      );
      await loadDiagnostics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Backup failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    setBusy(true);
    try {
      const data = await api.exportData();
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexus-ai-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onToast(locale === 'zh-CN' ? '已发起配置下载' : 'Configuration download started', 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Export failed';
      onToast(zh && message.includes('Check configuration')
        ? '无法导出。请检查配置格式、疑似凭据及文件大小。' : message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateExtensionPairing = async () => {
    try {
      const req = await api.createPairingDemo({
        kind: 'extension',
        name: 'Nexus Chrome Extension',
        browser: 'Chrome',
        extension_origin: 'chrome-extension://local-dev-preview',
      });
      onToast(
        locale === 'zh-CN'
          ? `收到扩展配对请求，核验码：${req.code}`
          : `Pairing request received. Code: ${req.code}`,
        'info',
      );
      await loadDiagnostics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create pairing', 'error');
    }
  };

  const handlePairingDecision = async (pairingId: string, decision: 'approve' | 'reject') => {
    try {
      await api.decidePairing(pairingId, decision);
      onToast(
        decision === 'approve'
          ? locale === 'zh-CN'
            ? '已批准客户端配对'
            : 'Client pairing approved'
          : locale === 'zh-CN'
            ? '已拒绝配对请求'
            : 'Pairing rejected',
        decision === 'approve' ? 'success' : 'info',
      );
      await loadDiagnostics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Decision failed', 'error');
    }
  };

  const handleRevoke = async (clientId: string) => {
    try {
      await api.revokeClient(clientId);
      onToast(locale === 'zh-CN' ? '已撤销客户端凭据并断开实时通道' : 'Client revoked', 'info');
      await loadDiagnostics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Revoke failed', 'error');
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] space-y-6 pb-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">
          {locale === 'zh-CN' ? '系统设置与诊断' : 'System Settings & Diagnostics'}
        </h1>
        <p className="mt-1 text-xs text-[var(--nx-text-secondary)]">
          {locale === 'zh-CN'
            ? `所有修改均写入本地 SQLite（当前配置版本 v${settings.version}）并通过本地事件总线实时广播`
            : `All changes persist to local SQLite (v${settings.version}) and broadcast via Local Event Bus`}
        </p>
      </div>

      {/* Appearance & Locale */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="nx-card rounded-2xl p-5">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-[var(--nx-text)]">
            <Moon className="h-4 w-4 text-indigo-400" />
            {locale === 'zh-CN' ? '外观主题' : 'Appearance Theme'}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {(['dark', 'light'] as Theme[]).map((t) => {
              const active = settings.theme === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => void onUpdateSettings({ theme: t })}
                  className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all ${
                    active
                      ? 'border-indigo-500 bg-indigo-500/12 text-[var(--nx-text)]'
                      : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-text-secondary)] hover:border-[var(--nx-border-strong)]'
                  }`}
                >
                  {t === 'dark' ? <Moon className="h-4 w-4 text-indigo-400" /> : <Sun className="h-4 w-4 text-amber-400" />}
                  <div>
                    <div className="text-xs font-semibold">
                      {t === 'dark'
                        ? locale === 'zh-CN'
                          ? '深空曜石（默认）'
                          : 'Obsidian Dark'
                        : locale === 'zh-CN'
                          ? '晴空浅色'
                          : 'Alabaster Light'}
                    </div>
                    <div className="text-[10px] text-[var(--nx-text-muted)]">
                      {t === 'dark' ? 'High contrast · Low glare' : 'Daylight workspace'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="nx-card rounded-2xl p-5">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-[var(--nx-text)]">
            <Globe className="h-4 w-4 text-cyan-400" />
            {locale === 'zh-CN' ? '界面语言与隐私' : 'Language & Privacy'}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {(['zh-CN', 'en-US'] as Locale[]).map((loc) => (
              <button
                key={loc}
                type="button"
                onClick={() => void onUpdateSettings({ locale: loc })}
                className={`rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition-all ${
                  settings.locale === loc
                    ? 'border-indigo-500 bg-indigo-500/12 text-[var(--nx-text)]'
                    : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-text-secondary)]'
                }`}
              >
                {loc === 'zh-CN' ? '简体中文（优先）' : 'English (US)'}
              </button>
            ))}
          </div>

          <div className="mt-4 space-y-2.5">
            <label className="flex cursor-pointer items-center justify-between rounded-xl bg-[var(--nx-surface-elevated)] px-3.5 py-2.5 text-xs">
              <span className="text-[var(--nx-text)]">
                {locale === 'zh-CN' ? '额外隐藏日志中的路径与提示词' : 'Also redact paths and prompts in logs'}
              </span>
              <input
                type="checkbox"
                checked={settings.privacy_redact_logs}
                onChange={(e) => void onUpdateSettings({ privacy_redact_logs: e.target.checked })}
                className="h-4 w-4 accent-indigo-500"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded-xl bg-[var(--nx-surface-elevated)] px-3.5 py-2.5 text-xs">
              <span className="text-[var(--nx-text)]">
                {locale === 'zh-CN' ? '启用本地系统通知' : 'Enable local desktop notifications'}
              </span>
              <input
                type="checkbox"
                checked={settings.notifications_enabled}
                onChange={(e) => void onUpdateSettings({ notifications_enabled: e.target.checked })}
                className="h-4 w-4 accent-indigo-500"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Local Service Diagnostics & Backup */}
      <div className="nx-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-[var(--nx-text)]">
              {locale === 'zh-CN' ? '本地后台服务与数据存储' : 'Local Backend Service & Storage'}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleBackup()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm shadow-indigo-500/25 transition-colors hover:bg-indigo-400 disabled:opacity-50"
            >
              <DatabaseBackup className="h-3.5 w-3.5" />
              {locale === 'zh-CN' ? '创建 SQLite 在线备份' : 'Create Online Backup'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExport()}
              className="nx-surface-elevated inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--nx-text)] hover:border-[var(--nx-border-strong)]"
            >
              <Download className="h-3.5 w-3.5" />
              {locale === 'zh-CN' ? '导出 JSON' : 'Export JSON'}
            </button>
            <input
              id="configuration-file"
              type="file"
              className="hidden"
              accept=".json,application/json"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) confirmAction(file);
              }}
            />
            <button type="button" disabled={busy} onClick={() => document.getElementById('configuration-file')?.click()}
              className="nx-surface-elevated inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--nx-text)] disabled:opacity-50">
              <Upload className="h-3.5 w-3.5" />{zh ? '导入 JSON' : 'Import JSON'}
            </button>
            <button type="button" disabled={busy} onClick={() => confirmAction('cleanup')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 px-3 py-1.5 text-xs font-medium text-rose-500 hover:bg-rose-500/10 disabled:opacity-50">
              <Trash2 className="h-3.5 w-3.5" />{zh ? '清理历史记录' : 'Clean up history'}
            </button>
          </div>
        </div>
        <p className="mt-3 text-xs leading-5 text-[var(--nx-text-muted)]">
          {zh ? 'JSON 仅迁移偏好设置、自定义模型、最新提示词和自动化规则。需要完整历史记录时，请创建 SQLite 在线备份。'
            : 'JSON includes preferences, custom models, latest prompts and automation rules. Use a SQLite backup for full history.'}
        </p>
        {result && <p role="status" className="mt-2 text-xs text-[var(--nx-text)]">{result}</p>}
        <dialog ref={confirmation} aria-labelledby="maintenance-title" onClose={() => setPending(null)}
          className="m-auto max-w-md rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 text-[var(--nx-text)] shadow-xl backdrop:bg-black/60">
          <h3 id="maintenance-title" className="text-base font-semibold">
            {pending === 'cleanup' ? (zh ? '确认清理历史记录？' : 'Clean up history?') : (zh ? '确认合并配置？' : 'Merge configuration?')}
          </h3>
          <p className="mt-3 break-words text-sm leading-6 text-[var(--nx-text-secondary)]">
            {pending === 'cleanup'
              ? (zh ? '将永久删除全部已读通知及 30 天前的运行日志。未读通知、任务、账本、用量历史及工作空间文件均保留。'
                : 'Permanently remove all read notifications and run logs older than 30 days. Unread notifications, tasks, charges, usage and workspace files are kept.')
              : (zh ? `从「${pending?.name}」合并设置、模型、提示词和规则。同名提示词内容变化时会追加版本。新模板默认私有，新增或修改的派发规则会停用。请仅导入可信文件。`
                : `Merge settings, models, prompts and rules from “${pending?.name}”. Changed prompts get a new version. New prompts are private. New or changed dispatch rules are disabled. Only use trusted files.`)}
          </p>
          <div className="mt-5 flex justify-end gap-3 text-sm">
            <button type="button" autoFocus onClick={() => confirmation.current?.close()} className="rounded-lg px-4 py-2">{zh ? '取消' : 'Cancel'}</button>
            <button type="button" disabled={busy} onClick={() => void handleConfirmed()}
              className={`rounded-lg px-4 py-2 text-white ${pending === 'cleanup' ? 'bg-rose-600' : 'bg-violet-600'}`}>
              {pending === 'cleanup' ? (zh ? '确认清理' : 'Delete history') : (zh ? '确认导入' : 'Import')}
            </button>
          </div>
        </dialog>

        {serviceHealth && (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Bind Address', value: `${serviceHealth.bind_address}:${serviceHealth.port}` },
              { label: 'SQLite Journal', value: serviceHealth.sqlite_wal ? 'WAL Enabled' : 'Standard' },
              { label: 'Schema / Protocol', value: `Schema v${serviceHealth.schema_version} · API v${serviceHealth.protocol_version}` },
              { label: 'Event Cursor', value: `#${serviceHealth.event_cursor} (${serviceHealth.connected_ws_clients} WS)` },
            ].map((stat) => (
              <div key={stat.label} className="nx-surface-elevated rounded-xl px-3.5 py-2.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--nx-text-muted)]">{stat.label}</div>
                <div className="nx-mono mt-1 text-xs font-semibold text-[var(--nx-text)]">{stat.value}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Browser Extension Pairing & Paired Clients */}
      <div className="nx-card rounded-2xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-semibold text-[var(--nx-text)]">
              {locale === 'zh-CN' ? '已配对客户端与扩展授权' : 'Paired Clients & Extension Auth'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSimulateExtensionPairing()}
              className="nx-surface-elevated inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]"
            >
              <Chrome className="h-3.5 w-3.5 text-indigo-400" />
              {locale === 'zh-CN' ? '发起测试扩展配对' : 'Test Extension Pairing'}
            </button>
            <button
              type="button"
              onClick={() => void loadDiagnostics()}
              className="nx-surface-elevated rounded-xl p-1.5 text-[var(--nx-text-secondary)] hover:text-[var(--nx-text)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Pending pairing requests */}
        {pairings.filter((p) => p.status === 'pending').length > 0 && (
          <div className="mb-4 space-y-2">
            {pairings
              .filter((p) => p.status === 'pending')
              .map((p) => (
                <div
                  key={p.pairing_id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[var(--nx-text)]">{p.name}</span>
                      <span className="nx-mono rounded-md bg-indigo-500 px-2 py-0.5 text-xs font-bold tracking-widest text-white">
                        {p.code}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--nx-text-secondary)]">
                      {p.browser ?? 'Browser'} · Scopes: {p.requested_scopes.join(', ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handlePairingDecision(p.pairing_id, 'approve')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-400"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {locale === 'zh-CN' ? '批准' : 'Approve'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePairingDecision(p.pairing_id, 'reject')}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500/25"
                    >
                      <X className="h-3.5 w-3.5" />
                      {locale === 'zh-CN' ? '拒绝' : 'Reject'}
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}

        {/* Active & Revoked Clients */}
        <div className="space-y-2">
          {clients.map((c) => (
            <div
              key={c.client_id}
              className="nx-surface-elevated flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[var(--nx-text)]">{c.name}</span>
                  <span className="nx-mono rounded bg-[var(--nx-bg)] px-1.5 py-0.5 text-[10px] text-[var(--nx-text-muted)]">
                    {c.kind}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      c.status === 'active'
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-rose-500/15 text-rose-400'
                    }`}
                  >
                    {c.status}
                  </span>
                </div>
                <div className="nx-mono mt-1 truncate text-[10px] text-[var(--nx-text-muted)]">
                  {c.client_id} · {c.scopes.join(', ')}
                </div>
              </div>
              {c.status === 'active' && c.client_id !== 'cli_desktop_primary' && (
                <button
                  type="button"
                  onClick={() => void handleRevoke(c.client_id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-400 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3 w-3" />
                  {locale === 'zh-CN' ? '撤销' : 'Revoke'}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Live Redacted Diagnostic Logs */}
      <div className="nx-card rounded-2xl p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-[var(--nx-text)]">
              {locale === 'zh-CN' ? '本地诊断日志（已脱敏）' : 'Local Diagnostic Logs (Redacted)'}
            </h2>
          </div>
          <span className="nx-mono text-[10px] text-[var(--nx-text-muted)]">{logs.length} entries</span>
        </div>
        <div className="nx-mono max-h-60 space-y-1 overflow-y-auto rounded-xl bg-[#06080d] p-3 text-[11px] text-slate-300 border border-white/5">
          {logs.map((entry) => (
            <div key={entry.id} className="flex items-start gap-2 leading-relaxed">
              <span className="shrink-0 text-slate-500">
                {new Date(entry.timestamp).toLocaleTimeString([], { hour12: false })}
              </span>
              <span
                className={`shrink-0 uppercase ${
                  entry.level === 'error'
                    ? 'text-rose-400'
                    : entry.level === 'warn'
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                [{entry.level}]
              </span>
              <span className="shrink-0 text-indigo-400">{entry.component}:</span>
              <span className="text-slate-200">{entry.message}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
