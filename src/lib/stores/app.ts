// ============================================================
// NEXTOPS v2 – App State Store
// ============================================================
import { writable, derived } from 'svelte/store';
import type { DashboardData, LogStreamResponse, AuditReport, DiagnosticReport, AppConfig, ScenarioInfo, ChatMessage } from '$lib/types';

// ── Theme & Appearance ───────────────────────────────────────
const THEME_KEY    = 'nextops_theme';
const FONT_SIZE_KEY = 'nextops_font_size';
const FONT_FAMILY_KEY = 'nextops_font_family';
const REFRESH_KEY  = 'nextops_refresh_interval';
const TIME_RANGE_KEY = 'nextops_time_range';
const PROFILES_KEY = 'nextops_settings_profiles';

export type ThemeName =
  | 'dark' | 'midnight' | 'matrix' | 'ocean' | 'crimson'
  | 'slate' | 'graphite' | 'dusk'
  | 'light' | 'warm' | 'ice';

export type FontSize = 'sm' | 'md' | 'lg' | 'xl';
export type FontFamily = 'inter' | 'mono' | 'jetbrains' | 'system' | 'pingfang' | 'roboto';

export const THEMES: Array<{ id: ThemeName; label: string; group: 'dark' | 'mid' | 'light' }> = [
  { id: 'dark',     label: '深空黑',    group: 'dark' },
  { id: 'midnight', label: '午夜藍',    group: 'dark' },
  { id: 'matrix',   label: '駭客綠',    group: 'dark' },
  { id: 'ocean',    label: '深海藍',    group: 'dark' },
  { id: 'crimson',  label: '暗紅霧',    group: 'dark' },
  { id: 'slate',    label: '石板灰',    group: 'mid'  },
  { id: 'graphite', label: '鑄鐵灰',    group: 'mid'  },
  { id: 'dusk',     label: '暮光紫',    group: 'mid'  },
  { id: 'light',    label: '純淨白',    group: 'light' },
  { id: 'warm',     label: '暖砂橙',    group: 'light' },
  { id: 'ice',      label: '冰藍晨霧',  group: 'light' },
];

export const FONT_SIZES: Array<{ id: FontSize; label: string; baseSize: string }> = [
  { id: 'sm', label: '小 (12px)',  baseSize: '12px' },
  { id: 'md', label: '中 (14px)',  baseSize: '14px' },
  { id: 'lg', label: '大 (16px)',  baseSize: '16px' },
  { id: 'xl', label: '超大 (18px)', baseSize: '18px' },
];

export const FONT_FAMILIES: Array<{ id: FontFamily; label: string; value: string }> = [
  { id: 'inter',     label: 'Inter (預設)',       value: "'Inter', 'PingFang TC', sans-serif" },
  { id: 'mono',      label: 'Monospace',           value: "'Courier New', monospace" },
  { id: 'jetbrains', label: 'JetBrains Mono',      value: "'JetBrains Mono', monospace" },
  { id: 'system',    label: 'System UI',           value: "system-ui, sans-serif" },
  { id: 'pingfang',  label: 'PingFang TC',         value: "'PingFang TC', 'Microsoft JhengHei', sans-serif" },
  { id: 'roboto',    label: 'Roboto',              value: "'Roboto', sans-serif" },
];

export interface SettingsProfile {
  name: string;
  theme: ThemeName;
  fontSize: FontSize;
  fontFamily: FontFamily;
  createdAt: string;
}

// ── Store Definitions ────────────────────────────────────────
export const theme = writable<ThemeName>('dark');
export const fontSize = writable<FontSize>('md');
export const fontFamily = writable<FontFamily>('inter');
export const refreshInterval = writable<number>(0); // seconds; 0 = off
export const timeRange = writable<string>('1h');
export const settingsProfiles = writable<SettingsProfile[]>([]);

// ── Data Stores ──────────────────────────────────────────────
export const dashboardData = writable<DashboardData | null>(null);
export const dashboardLoading = writable(false);
export const dashboardRefreshing = writable(false);

export const logData = writable<LogStreamResponse>({ logs: [], total: 0, hasMore: false, dataSource: 'mock' });
export const logLoading = writable(false);

export const auditData = writable<AuditReport | null>(null);
export const auditLoading = writable(false);
export const selectedAuditCluster = writable<string>('lh-prod');

export const reportData = writable<DiagnosticReport | null>(null);
export const reportLoading = writable(false);

export const configData = writable<AppConfig | null>(null);

// ── Chat ─────────────────────────────────────────────────────
export const chatHistory = writable<ChatMessage[]>([]);
export const chatLoading = writable(false);

// ── UI State ─────────────────────────────────────────────────
export const showConfigModal = writable(false);
export const showScenarioModal = writable(false);
export const scenarios = writable<ScenarioInfo[]>([]);
export const toasts = writable<Array<{ id: string; msg: string; type: 'success' | 'error' | 'info' }>>([]);

// ── Refresh Presets ───────────────────────────────────────────
export const REFRESH_PRESETS = [
  { label: '關閉', value: 0 },
  { label: '1s',  value: 1 },
  { label: '5s',  value: 5 },
  { label: '15s', value: 15 },
  { label: '30s', value: 30 },
  { label: '1m',  value: 60 },
  { label: '5m',  value: 300 },
  { label: '15m', value: 900 },
];

export const TIME_RANGE_PRESETS = [
  { label: '最近 5m',  value: '5m' },
  { label: '最近 15m', value: '15m' },
  { label: '最近 30m', value: '30m' },
  { label: '最近 1h',  value: '1h' },
  { label: '最近 3h',  value: '3h' },
  { label: '最近 6h',  value: '6h' },
  { label: '最近 12h', value: '12h' },
  { label: '最近 24h', value: '24h' },
  { label: '最近 7d',  value: '7d' },
];

// ── Persistence helpers ───────────────────────────────────────
export function loadTheme(): void {
  if (typeof localStorage === 'undefined') return;
  const t = localStorage.getItem(THEME_KEY) as ThemeName | null;
  if (t) theme.set(t);
}
export function saveTheme(t: ThemeName): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_KEY, t);
  theme.set(t);
  applyTheme(t);
}

export function loadFontSize(): void {
  if (typeof localStorage === 'undefined') return;
  const f = localStorage.getItem(FONT_SIZE_KEY) as FontSize | null;
  if (f) fontSize.set(f);
}
export function saveFontSize(f: FontSize): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(FONT_SIZE_KEY, f);
  fontSize.set(f);
  applyFontSize(f);
}

export function loadFontFamily(): void {
  if (typeof localStorage === 'undefined') return;
  const f = localStorage.getItem(FONT_FAMILY_KEY) as FontFamily | null;
  if (f) fontFamily.set(f);
}
export function saveFontFamily(f: FontFamily): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(FONT_FAMILY_KEY, f);
  fontFamily.set(f);
  applyFontFamily(f);
}

export function loadRefreshSettings(): void {
  if (typeof localStorage === 'undefined') return;
  const r = localStorage.getItem(REFRESH_KEY);
  if (r) refreshInterval.set(Number(r));
  const t = localStorage.getItem(TIME_RANGE_KEY);
  if (t) timeRange.set(t);
}
export function saveRefreshInterval(v: number): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(REFRESH_KEY, String(v));
  refreshInterval.set(v);
}
export function saveTimeRange(v: string): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(TIME_RANGE_KEY, v);
  timeRange.set(v);
}

export function loadSettingsProfiles(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (raw) settingsProfiles.set(JSON.parse(raw));
  } catch { /* ignore */ }
}
export function saveSettingsProfile(name: string, t: ThemeName, f: FontSize, ff: FontFamily): void {
  settingsProfiles.update(profiles => {
    const existing = profiles.findIndex(p => p.name === name);
    const entry: SettingsProfile = { name, theme: t, fontSize: f, fontFamily: ff, createdAt: new Date().toISOString() };
    if (existing >= 0) profiles[existing] = entry;
    else profiles.push(entry);
    if (typeof localStorage !== 'undefined') localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
    return [...profiles];
  });
}
export function deleteSettingsProfile(name: string): void {
  settingsProfiles.update(profiles => {
    const updated = profiles.filter(p => p.name !== name);
    if (typeof localStorage !== 'undefined') localStorage.setItem(PROFILES_KEY, JSON.stringify(updated));
    return updated;
  });
}

// ── DOM application ───────────────────────────────────────────
export function applyTheme(t: ThemeName): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', t);
  }
}

export function applyFontSize(f: FontSize): void {
  if (typeof document !== 'undefined') {
    const sizes: Record<FontSize, string> = { sm: '12px', md: '14px', lg: '16px', xl: '18px' };
    document.documentElement.style.setProperty('--font-base', sizes[f]);
  }
}

export function applyFontFamily(f: FontFamily): void {
  if (typeof document !== 'undefined') {
    const fam = FONT_FAMILIES.find(x => x.id === f);
    if (fam) document.documentElement.style.setProperty('--font-family', fam.value);
  }
}

// ── Toast ─────────────────────────────────────────────────────
export function showToast(msg: string, type: 'success' | 'error' | 'info' = 'info', ms = 4000): void {
  const id = `toast-${Date.now()}`;
  toasts.update(t => [...t, { id, msg, type }]);
  setTimeout(() => toasts.update(t => t.filter(x => x.id !== id)), ms);
}
