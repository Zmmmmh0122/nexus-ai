import React from 'react';
import {
  Activity,
  Bot,
  Cpu,
  FolderKanban,
  LayoutDashboard,
  Settings as SettingsIcon,
  Sparkles,
  Workflow,
  Zap,
} from 'lucide-react';
import type { Locale, ModuleId, ServiceHealth } from '@nexus-ai/contracts';
import { MODULE_META } from '../lib/i18n';

interface SidebarProps {
  activeModule: ModuleId;
  onSelect: (id: ModuleId) => void;
  locale: Locale;
  serviceHealth: ServiceHealth | null;
  connected: boolean;
}

const ICONS: Record<ModuleId, React.ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard,
  usage: Activity,
  agents: Bot,
  models: Cpu,
  prompts: Sparkles,
  workspaces: FolderKanban,
  automations: Workflow,
  settings: SettingsIcon,
};

const GROUPS: Array<{ key: 'command' | 'assets' | 'system'; zh: string; en: string; items: ModuleId[] }> = [
  { key: 'command', zh: '控制中心', en: 'Command', items: ['overview', 'usage', 'agents'] },
  { key: 'assets', zh: '智能资产', en: 'Intelligence', items: ['models', 'prompts', 'workspaces', 'automations'] },
  { key: 'system', zh: '系统', en: 'System', items: ['settings'] },
];

export const Sidebar: React.FC<SidebarProps> = ({ activeModule, onSelect, locale, serviceHealth, connected }) => {
  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-[var(--nx-border)] bg-[var(--nx-surface)]/80 backdrop-blur-xl">
      {/* Brand header */}
      <div className="nx-drag-region flex items-center gap-3 px-5 pt-5 pb-4">
        <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-cyan-400 shadow-lg shadow-indigo-500/25">
          <Zap className="h-4.5 w-4.5 text-white" strokeWidth={2.4} />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-semibold tracking-tight text-[var(--nx-text)]">Nexus AI</span>
            <span className="rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-400">
              智枢
            </span>
          </div>
          <p className="truncate text-[11px] text-[var(--nx-text-muted)]">
            {locale === 'zh-CN' ? '个人统一 AI 控制中心' : 'Unified AI Command Center'}
          </p>
        </div>
      </div>

      {/* Navigation groups */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
        {GROUPS.map((group) => (
          <div key={group.key}>
            <div className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-wider text-[var(--nx-text-muted)] uppercase">
              {locale === 'zh-CN' ? group.zh : group.en}
            </div>
            <div className="space-y-0.5">
              {group.items.map((id) => {
                const Icon = ICONS[id];
                const meta = MODULE_META[id];
                const isActive = activeModule === id;
                const isReady =
                  id === 'overview' ||
                  id === 'usage' ||
                  id === 'agents' ||
                  id === 'models' ||
                  id === 'prompts' ||
                  id === 'settings';

                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelect(id)}
                    className={`nx-no-drag group relative flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] font-medium transition-all ${
                      isActive
                        ? 'bg-indigo-500/12 text-indigo-500 dark:text-indigo-300 shadow-[inset_0_0_0_1px_rgba(99,102,241,0.28)]'
                        : 'text-[var(--nx-text-secondary)] hover:bg-[var(--nx-surface-elevated)] hover:text-[var(--nx-text)]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon
                        className={`h-4 w-4 shrink-0 transition-colors ${
                          isActive
                            ? 'text-indigo-500 dark:text-indigo-400'
                            : 'text-[var(--nx-text-muted)] group-hover:text-[var(--nx-text)]'
                        }`}
                      />
                      <span className="truncate">{locale === 'zh-CN' ? meta.zh : meta.en}</span>
                    </span>
                    {!isReady && (
                      <span className="nx-mono rounded-md border border-[var(--nx-border)] px-1.5 py-0.5 text-[10px] text-[var(--nx-text-muted)]">
                        {meta.targetVersion}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Local service status footer */}
      <div className="border-t border-[var(--nx-border)] p-3">
        <button
          type="button"
          onClick={() => onSelect('settings')}
          className="nx-surface-elevated flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition-colors hover:border-[var(--nx-border-strong)]"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  connected ? 'nx-live-dot bg-emerald-500' : 'bg-rose-500'
                }`}
              />
            </span>
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-[var(--nx-text)]">
                {connected
                  ? locale === 'zh-CN'
                    ? '本地服务在线'
                    : 'Local Service Live'
                  : locale === 'zh-CN'
                    ? '服务未连接'
                    : 'Service Offline'}
              </div>
              <div className="nx-mono truncate text-[10px] text-[var(--nx-text-muted)]">
                {serviceHealth ? `${serviceHealth.bind_address}:${serviceHealth.port}` : '127.0.0.1'}
              </div>
            </div>
          </div>
          <span className="nx-mono rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-500 dark:text-emerald-400">
            v{serviceHealth?.app_version ?? '0.1.0'}
          </span>
        </button>
      </div>
    </aside>
  );
};
