// ============================================================
// NEXTOPS v2 – Auth Store
// ============================================================
import { writable, derived } from 'svelte/store';
import type { LoginSession, UserRole, SafeUser } from '$lib/types/auth';
import { ROLE_ORDER, ROLE_PERMISSIONS } from '$lib/types/auth';

const SESSION_KEY = 'nextops_session';

// ── State ────────────────────────────────────────────────────
export const session = writable<LoginSession | null>(null);
export const authLoading = writable(false);
export const loginError = writable<string | null>(null);
export const loginStep = writable<'credentials' | 'totp'>('credentials');
export const loginChallenge = writable<string | null>(null);
export const loginMethod = writable<string>('local');
export const enabledMethods = writable<Array<{ type: string; instanceUrl?: string }>>([]);

// ── Derived ──────────────────────────────────────────────────
export const isLoggedIn = derived(session, ($s) => !!$s);
export const currentUser = derived(session, ($s) => $s?.user ?? null);
export const currentRole = derived(session, ($s) => ($s?.role ?? 'viewer') as UserRole);

export const permissions = derived(currentRole, ($role) =>
  ROLE_PERMISSIONS[$role] ?? []
);

export function can(permission: string): boolean {
  const perms = ROLE_PERMISSIONS[ROLE_ORDER.includes('admin' as UserRole) ? 'admin' : 'viewer'];
  // This is a utility function – use derived store in components
  return perms.includes(permission);
}

// ── Derived can() helper for reactive use ────────────────────
export const hasPerm = (permission: string) =>
  derived(permissions, ($perms) => $perms.includes(permission));

// ── Session persistence ──────────────────────────────────────
export function saveSession(s: LoginSession) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  } catch { /* ignore */ }
  session.set(s);
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch { /* ignore */ }
  session.set(null);
}

export function restoreSession(): LoginSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as LoginSession;
    // Check expiry
    if (s.expiresAt && new Date(s.expiresAt) < new Date()) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    session.set(s);
    return s;
  } catch {
    return null;
  }
}

// ── Permission check (use in component logic) ─────────────────
export function checkCan(role: UserRole, permission: string): boolean {
  return (ROLE_PERMISSIONS[role] ?? []).includes(permission);
}

export function hasMinRole(userRole: UserRole, minRole: UserRole): boolean {
  return ROLE_ORDER.indexOf(userRole) >= ROLE_ORDER.indexOf(minRole);
}
