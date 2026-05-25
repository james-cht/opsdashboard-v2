// ============================================================
// NEXTOPS v2 – API Client (browser-side fetch)
// ============================================================
import type {
  ApiResponse, DashboardData, DiagnosticReport,
  LogStreamResponse, AuditReport, ChatResponse, ChatRequest,
  ScenarioInfo, AppConfig, AlertItem,
} from '$lib/types';
import type { LoginSession, SafeUser, AuthSettings, AuthMethodConfig } from '$lib/types/auth';
import { session } from '$lib/stores/auth';
import { get } from 'svelte/store';

const API_BASE  = '/api/v1';
const AUTH_BASE = '/auth';

function getToken(): string {
  const s = get(session);
  return s?.token ?? '';
}

async function request<T>(
  url: string,
  options: RequestInit = {},
  authenticated = true
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> ?? {}),
  };
  if (authenticated) {
    const token = getToken();
    if (token) headers['X-Session-Token'] = token;
  }
  try {
    const res = await fetch(url, { ...options, headers });
    const data = await res.json();
    return data as ApiResponse<T>;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: msg, timestamp: new Date().toISOString() };
  }
}

// ── AUTH ─────────────────────────────────────────────────────
export const authApi = {
  login: (body: Record<string, unknown>) =>
    request<LoginSession>(`${AUTH_BASE}/login`, { method: 'POST', body: JSON.stringify(body) }, false),

  totp: (challengeToken: string, code: string) =>
    request<LoginSession>(`${AUTH_BASE}/totp`, { method: 'POST', body: JSON.stringify({ challengeToken, code }) }, false),

  me: () => request<{ user: SafeUser; role: string; authMethod: string; expiresAt: number; permissions: string[] }>(`${AUTH_BASE}/me`),

  logout: () => request<{ message: string }>(`${AUTH_BASE}/logout`, { method: 'POST' }),

  methods: () => request<Array<{ type: string; instanceUrl?: string }>>(`${AUTH_BASE}/methods`, {}, false),

  // Users
  getUsers: () => request<SafeUser[]>(`${AUTH_BASE}/users`),
  getUser: (id: string) => request<SafeUser>(`${AUTH_BASE}/users/${id}`),
  createUser: (body: Record<string, unknown>) =>
    request<SafeUser>(`${AUTH_BASE}/users`, { method: 'POST', body: JSON.stringify(body) }),
  updateUser: (id: string, body: Record<string, unknown>) =>
    request<SafeUser>(`${AUTH_BASE}/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteUser: (id: string) =>
    request<{ deleted: string }>(`${AUTH_BASE}/users/${id}`, { method: 'DELETE' }),
  changePassword: (id: string, newPassword: string) =>
    request<{ message: string }>(`${AUTH_BASE}/users/${id}/password`, { method: 'POST', body: JSON.stringify({ newPassword }) }),
  setUserMethod: (id: string, type: string, body: Record<string, unknown>) =>
    request<SafeUser>(`${AUTH_BASE}/users/${id}/methods/${type}`, { method: 'PATCH', body: JSON.stringify(body) }),
  forceLogout: (id: string) =>
    request<{ message: string }>(`${AUTH_BASE}/users/${id}/force-logout`, { method: 'POST' }),

  // Auth settings
  getSettings: () => request<AuthSettings>(`${AUTH_BASE}/settings`),
  updateMethod: (body: AuthMethodConfig) =>
    request<{ message: string; settings: AuthSettings }>(`${AUTH_BASE}/settings/method`, { method: 'PATCH', body: JSON.stringify(body) }),
  updateGeneral: (body: Record<string, unknown>) =>
    request<{ message: string; settings: AuthSettings }>(`${AUTH_BASE}/settings/general`, { method: 'PATCH', body: JSON.stringify(body) }),
};

// ── API ──────────────────────────────────────────────────────
export const api = {
  health: () => request<Record<string, unknown>>(`${API_BASE}/health`, {}, false),
  config: () => request<AppConfig>(`${API_BASE}/config`),
  demo: {
    get: () => request<{ demoMode: boolean }>(`${API_BASE}/demo`),
    set: (enabled: boolean) =>
      request<{ demoMode: boolean }>(`${API_BASE}/demo`, { method: 'POST', body: JSON.stringify({ enabled }) }),
  },
  dashboard: (timeRange = '1h') =>
    request<DashboardData>(`${API_BASE}/dashboard?timeRange=${timeRange}`),
  clusters: () => request<Cluster[]>(`${API_BASE}/clusters`),
  cluster: (id: string) => request<Cluster>(`${API_BASE}/clusters/${id}`),
  diagnostics: (clusterId: string) =>
    request<DiagnosticReport>(`${API_BASE}/diagnostics/${clusterId}`),
  alerts: (clusterId?: string) =>
    request<AlertItem[]>(`${API_BASE}/alerts${clusterId ? `?clusterId=${clusterId}` : ''}`),
  logs: (params: { page?: number; pageSize?: number; level?: string; cluster?: string; timeRange?: string }) => {
    const q = new URLSearchParams();
    if (params.page !== undefined)    q.set('page',      String(params.page));
    if (params.pageSize !== undefined) q.set('pageSize', String(params.pageSize));
    if (params.level)    q.set('level',   params.level);
    if (params.cluster)  q.set('cluster', params.cluster);
    if (params.timeRange) q.set('timeRange', params.timeRange);
    return request<LogStreamResponse>(`${API_BASE}/logs?${q}`);
  },
  audit: (clusterId: string) =>
    request<AuditReport>(`${API_BASE}/audit/${clusterId}`),
  aiChat: (body: ChatRequest) =>
    request<ChatResponse>(`${API_BASE}/ai/chat`, { method: 'POST', body: JSON.stringify(body) }),
  setAiKey: (key: string) =>
    request<{ runtimeKeySet: boolean }>(`${API_BASE}/ai/key`, { method: 'PUT', body: JSON.stringify({ key }) }),
  scenarios: () => request<ScenarioInfo[]>(`${API_BASE}/scenarios`),
  activateScenario: (id: string) =>
    request<{ activated: string; dashboard: DashboardData; scenarios: ScenarioInfo[] }>(
      `${API_BASE}/scenarios/activate`, { method: 'POST', body: JSON.stringify({ id }) }
    ),
  proxy: {
    get: () => request<Record<string, unknown>>(`${API_BASE}/proxy`),
    update: (body: Record<string, unknown>) =>
      request<Record<string, unknown>>(`${API_BASE}/proxy`, { method: 'PUT', body: JSON.stringify(body) }),
    reset: () => request<Record<string, unknown>>(`${API_BASE}/proxy`, { method: 'DELETE' }),
  },
};

// Re-export Cluster type for use in components
export type { Cluster } from '$lib/types';
