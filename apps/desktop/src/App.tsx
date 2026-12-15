import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Info, XCircle } from 'lucide-react';
import {
  DEFAULT_DASHBOARD_CARDS,
  type ModuleId,
  type OverviewSnapshot,
  type Settings,
  type TimeRange,
} from '@nexus-ai/contracts';
import { getNexusApi } from './lib/api';
import { Sidebar } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import { UsageView } from './components/UsageView';
import { AgentsView } from './components/AgentsView';
import { ModelsView } from './components/ModelsView';
import { PromptsView } from './components/PromptsView';
import { SettingsView } from './components/SettingsView';
import { RoadmapModuleView } from './components/RoadmapModuleView';

interface ToastState {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}

const FALLBACK_SETTINGS: Settings = {
  version: 0,
  theme: 'dark',
  locale: 'zh-CN',
  timezone: 'Asia/Shanghai',
  dashboard_time_range: '24h',
  dashboard_cards: DEFAULT_DASHBOARD_CARDS,
  privacy_redact_logs: true,
  notifications_enabled: true,
  auto_start_service: false,
  updated_at: new Date().toISOString(),
};

export const App: React.FC = () => {
  const api = getNexusApi();
  const [activeModule, setActiveModule] = useState<ModuleId>('overview');
  const [settings, setSettings] = useState<Settings>(FALLBACK_SETTINGS);
  const [overview, setOverview] = useState<OverviewSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now();
    setToast({ id, message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3400);
  }, []);

  const refreshAll = useCallback(
    async (rangeOverride?: TimeRange) => {
      setLoading(true);
      try {
        const [s, o] = await Promise.all([api.getSettings(), api.getOverview(rangeOverride)]);
        setSettings(s);
        setOverview(o);
        setConnected(true);
      } catch (err) {
        setConnected(false);
        showToast(err instanceof Error ? err.message : 'Unable to reach Nexus local service', 'error');
      } finally {
        setLoading(false);
      }
    },
    [api, showToast],
  );

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Apply dark/light theme class on document root
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  // Subscribe to real-time events from Local Event Bus
  useEffect(() => {
    return api.onEvent((msg) => {
      if (msg.kind === 'event' || msg.kind === 'resync_required') {
        void refreshAll();
      }
    });
  }, [api, refreshAll]);

  const handleUpdateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      try {
        const updated = await api.updateSettings(
          {
            expected_version: settings.version,
            ...patch,
          },
          `ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        );
        setSettings(updated);
        const nextOverview = await api.getOverview(updated.dashboard_time_range);
        setOverview(nextOverview);
        showToast(updated.locale === 'zh-CN' ? '设置已保存到本地数据库' : 'Settings saved to SQLite', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to save settings', 'error');
        await refreshAll();
      }
    },
    [api, settings.version, showToast, refreshAll],
  );

  const handleToggleCard = (cardId: string) => {
    const nextCards = settings.dashboard_cards.map((c) => (c.id === cardId ? { ...c, visible: !c.visible } : c));
    void handleUpdateSettings({ dashboard_cards: nextCards });
  };

  const handleSyncLocalAccounts = async () => {
    setLoading(true);
    try {
      const res = await api.discoverLocalAccounts();
      await refreshAll();
      showToast(
        res.details.length > 0
          ? res.details.join(' · ')
          : `已同步 ${res.synced_connections} 个本机账号`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Local account sync failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="nx-app-shell flex h-screen w-screen overflow-hidden">
      <Sidebar
        activeModule={activeModule}
        onSelect={setActiveModule}
        locale={settings.locale}
        serviceHealth={overview?.service ?? null}
        connected={connected}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sleek top drag bar (accommodates Windows 11 titleBarOverlay) */}
        <header className="nx-drag-region flex h-10 shrink-0 items-center justify-between border-b border-[var(--nx-border)] px-6">
          <div className="flex items-center gap-2 text-[11px] text-[var(--nx-text-muted)]">
            <span className="font-medium text-[var(--nx-text-secondary)]">Nexus AI</span>
            <span>/</span>
            <span className="capitalize text-[var(--nx-text)]">{activeModule}</span>
          </div>
          <div className="mr-28 hidden items-center gap-2 text-[11px] text-[var(--nx-text-muted)] sm:flex">
            <span className="nx-mono">V0.4 Intelligence Center</span>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 overflow-y-auto px-6 py-6 lg:px-8">
          {activeModule === 'overview' && (
            <OverviewView
              snapshot={overview}
              loading={loading}
              locale={settings.locale}
              cards={settings.dashboard_cards}
              onChangeTimeRange={(range) => void handleUpdateSettings({ dashboard_time_range: range })}
              onToggleCard={handleToggleCard}
              onRefresh={() => void refreshAll()}
              onSyncLocalAccounts={() => void handleSyncLocalAccounts()}
              onNavigate={setActiveModule}
            />
          )}

          {activeModule === 'usage' && (
            <UsageView
              locale={settings.locale}
              timeRange={settings.dashboard_time_range}
              onChangeTimeRange={(range) => void handleUpdateSettings({ dashboard_time_range: range })}
              onToast={showToast}
              onDataChanged={() => void refreshAll()}
            />
          )}

          {activeModule === 'agents' && (
            <AgentsView
              locale={settings.locale}
              onToast={showToast}
              onDataChanged={() => void refreshAll()}
            />
          )}

          {activeModule === 'models' && (
            <ModelsView locale={settings.locale} onToast={showToast} />
          )}

          {activeModule === 'prompts' && (
            <PromptsView locale={settings.locale} onToast={showToast} />
          )}

          {activeModule === 'settings' && (
            <SettingsView
              settings={settings}
              serviceHealth={overview?.service ?? null}
              onUpdateSettings={handleUpdateSettings}
              onToast={showToast}
            />
          )}

          {activeModule !== 'overview' &&
            activeModule !== 'usage' &&
            activeModule !== 'agents' &&
            activeModule !== 'models' &&
            activeModule !== 'prompts' &&
            activeModule !== 'settings' && <RoadmapModuleView moduleId={activeModule} locale={settings.locale} />}
        </main>
      </div>

      {/* Floating Toast */}
      {toast && (
        <div className="fixed right-6 bottom-6 z-50 flex items-center gap-2.5 rounded-2xl border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-4 py-3 text-xs font-medium text-[var(--nx-text)] shadow-2xl">
          {toast.tone === 'success' && <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
          {toast.tone === 'error' && <XCircle className="h-4 w-4 text-rose-400" />}
          {toast.tone === 'info' && <Info className="h-4 w-4 text-indigo-400" />}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
};
