// ============================================================
// NEXTOPS – Auth & RBAC Type Definitions
// Clean Architecture: Domain layer — no framework dependencies
// ============================================================

// ── Roles (RBAC hierarchy) ───────────────────────────────────
// Ordered from lowest to highest privilege.
// Each role implicitly includes all permissions of roles below it.
export type UserRole =
  | 'viewer'      // read-only: dashboard, logs
  | 'operator'    // viewer + diagnostics, AI chat
  | 'engineer'    // operator + audit, scenario switching
  | 'admin';      // engineer + user management, config, all auth settings

// ── Auth Method identifiers ──────────────────────────────────
export type AuthMethodType =
  | 'local'        // username + password (always available as fallback)
  | 'totp'         // TOTP 2FA (RFC 6238 — Google Authenticator compatible)
  | 'ad'           // Active Directory / LDAP bind
  | 'gitlab';      // GitLab OAuth 2.0

// ── Per-method configuration (stored in AuthSettings) ────────
export interface LocalAuthConfig {
  type: 'local';
  enabled: true;        // local is always enabled — cannot be disabled
}

export interface TotpAuthConfig {
  type: 'totp';
  enabled: boolean;
  issuer: string;       // e.g. "NEXTOPS"
  digits: 6 | 8;
  period: 30 | 60;      // seconds
}

export interface AdAuthConfig {
  type: 'ad';
  enabled: boolean;
  ldapUrl: string;      // e.g. "ldap://dc.company.com:389"
  bindDn: string;       // service account DN
  baseDn: string;       // search base
  usernameAttr: string; // e.g. "sAMAccountName" or "userPrincipalName"
  groupAttr: string;    // attribute carrying group membership
  tlsEnabled: boolean;
  defaultRole: UserRole;
}

export interface GitLabAuthConfig {
  type: 'gitlab';
  enabled: boolean;
  instanceUrl: string;  // e.g. "https://gitlab.company.com"
  clientId: string;
  clientSecret: string; // stored as env secret, shown masked in UI
  callbackUrl: string;  // e.g. "https://nextops.company.com/auth/gitlab/callback"
  defaultRole: UserRole;
  allowedGroups: string[]; // GitLab group paths; empty = allow all
}

export type AuthMethodConfig =
  | LocalAuthConfig
  | TotpAuthConfig
  | AdAuthConfig
  | GitLabAuthConfig;

// ── Per-user auth method assignment ─────────────────────────
export interface UserAuthMethod {
  type: AuthMethodType;
  enabled: boolean;
  // TOTP-specific: secret key (NEVER sent to frontend, stored hashed/encrypted)
  totpSecret?: string;
  totpVerified?: boolean;    // true once user has confirmed a valid OTP
  // AD/GitLab: external subject identifier
  externalId?: string;
  externalEmail?: string;
}

// ── User record ──────────────────────────────────────────────
export interface User {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: UserRole;
  enabled: boolean;
  // Which auth methods this specific user may use
  authMethods: UserAuthMethod[];
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
  lastLoginMethod?: AuthMethodType;
  // Soft metadata
  avatarInitials?: string;  // auto-derived from displayName
  department?: string;
  note?: string;
}

// ── Safe user (no secrets, safe to send to frontend) ─────────
export type SafeUser = Omit<User, 'authMethods'> & {
  authMethods: Array<{ type: AuthMethodType; enabled: boolean; totpVerified?: boolean }>;
};

// ── Global auth settings (admin-controlled) ──────────────────
export interface AuthSettings {
  methods: AuthMethodConfig[];        // one entry per method type
  sessionTtlMs: number;               // default 8 h
  maxFailedAttempts: number;          // before lockout (0 = disabled)
  lockoutDurationMs: number;
  requireMfaForRoles: UserRole[];     // roles that MUST have 2FA enabled
}

// ── Session / Token ──────────────────────────────────────────
export interface SessionPayload {
  sub: string;        // user.id
  username: string;
  role: UserRole;
  authMethod: AuthMethodType;
  iat: number;        // issued-at ms
  exp: number;        // expiry ms
}

export interface Session {
  token: string;      // opaque session token (stored in memory + localStorage)
  user: SafeUser;
  expiresAt: number;  // ms
}

// ── Login request shapes ─────────────────────────────────────
export interface LocalLoginRequest {
  method: 'local';
  username: string;
  password: string;
  totpCode?: string;  // if 2FA is also required for this user
}

export interface AdLoginRequest {
  method: 'ad';
  username: string;
  password: string;   // used for LDAP bind
  totpCode?: string;
}

export interface GitLabLoginRequest {
  method: 'gitlab';
  code: string;       // OAuth authorization code
  state: string;
}

export type LoginRequest = LocalLoginRequest | AdLoginRequest | GitLabLoginRequest;

// ── Auth API response shapes ─────────────────────────────────
export interface LoginSuccess {
  ok: true;
  session: Session;
  requireTotp?: false;
}

export interface TotpChallenge {
  ok: true;
  requireTotp: true;
  challengeToken: string; // short-lived token to submit OTP against
}

export interface LoginFailure {
  ok: false;
  error: string;
  code: 401 | 403 | 423 | 429;
}

export type LoginResponse = LoginSuccess | TotpChallenge | LoginFailure;

// ── RBAC permission map ──────────────────────────────────────
export type Permission =
  | 'dashboard:read'
  | 'logs:read'
  | 'diagnostics:read'
  | 'audit:read'
  | 'ai:chat'
  | 'scenarios:read'
  | 'scenarios:write'
  | 'users:read'
  | 'users:write'
  | 'config:read'
  | 'config:write'
  | 'auth:read'
  | 'auth:write';

export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  viewer: [
    'dashboard:read',
    'logs:read',
  ],
  operator: [
    'dashboard:read',
    'logs:read',
    'diagnostics:read',
    'ai:chat',
  ],
  engineer: [
    'dashboard:read',
    'logs:read',
    'diagnostics:read',
    'audit:read',
    'ai:chat',
    'scenarios:read',
    'scenarios:write',
  ],
  admin: [
    'dashboard:read',
    'logs:read',
    'diagnostics:read',
    'audit:read',
    'ai:chat',
    'scenarios:read',
    'scenarios:write',
    'users:read',
    'users:write',
    'config:read',
    'config:write',
    'auth:read',
    'auth:write',
  ],
};

/** Check if a role has a specific permission (additive model). */
export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

/** Human-readable role labels for the UI. */
export const ROLE_LABELS: Record<UserRole, string> = {
  viewer:   '檢視員',
  operator: '操作員',
  engineer: '工程師',
  admin:    '管理員',
};

export const ROLE_COLORS: Record<UserRole, string> = {
  viewer:   '#64748b',
  operator: '#60a5fa',
  engineer: '#34d399',
  admin:    '#f59e0b',
};

export const AUTH_METHOD_LABELS: Record<AuthMethodType, string> = {
  local:  '帳密登入',
  totp:   '雙因素驗證 (TOTP)',
  ad:     'Active Directory',
  gitlab: 'GitLab OAuth',
};

export const AUTH_METHOD_ICONS: Record<AuthMethodType, string> = {
  local:  'fa-key',
  totp:   'fa-shield-alt',
  ad:     'fa-sitemap',
  gitlab: 'fa-gitlab',
};
