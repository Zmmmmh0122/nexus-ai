import type { DashboardCardConfig } from './index.js';

export const CONFIG_MAX_BYTES = 8 * 1024 * 1024;
export const APP_VERSION = '1.0.0' as const;
export const DEFAULT_DASHBOARD_CARDS: DashboardCardConfig[] = [
  { id: 'kpi_summary', visible: true, order: 0 },
  { id: 'platform_status', visible: true, order: 1 },
  { id: 'usage_trend', visible: true, order: 2 },
  { id: 'recent_activity', visible: true, order: 3 },
  { id: 'module_matrix', visible: true, order: 4 },
];
