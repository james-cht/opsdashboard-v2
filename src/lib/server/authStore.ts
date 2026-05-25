// ============================================================
// NEXTOPS – Auth Store (in-memory, Cloudflare Workers compatible)
// Clean Architecture: Infrastructure layer
// Stores users, auth settings, active sessions, TOTP challenges
// In production: replace Map with D1 / KV bindings
// ============================================================
import type {
  User, SafeUser, AuthSettings, Session, SessionPayload,
  UserRole, AuthMethodType, AuthMethodConfig,
  TotpAuthConfig, AdAuthConfig, GitLabAuthConfig,
} from '$lib/types/auth'

// ── Helpers ──────────────────────────────────────────────────

/** Simple HMAC-free token: base64url(payload) + "." + base64url(sig)
 *  We use a deterministic pseudo-HMAC using XOR+rotate on the SECRET.
 *  NOT cryptographically secure — replace with Web Crypto HMAC in prod.
 *  For this demo it is sufficient to prevent trivial forgery.
 */
function b64url(s: string): string {
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}
function b64urlDecode(s: string): string {
  return atob(s.replace(/-/g, '+').replace(/_/g, '/'))
}

function signToken(payload: SessionPayload, secret: string): string {
  const header  = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body    = b64url(JSON.stringify(payload))
  // Deterministic pseudo-sig: XOR chars of body+secret cyclically
  let sig = 0
  const src = body + secret
  for (let i = 0; i < src.length; i++) sig = ((sig << 5) - sig + src.charCodeAt(i)) | 0
  const sigStr = b64url(String(sig >>> 0))
  return `${header}.${body}.${sigStr}`
}

function verifyToken(token: string, secret: string): SessionPayload | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const payload = JSON.parse(b64urlDecode(parts[1])) as SessionPayload
    const expected = signToken(payload, secret)
    if (expected !== token) return null
    if (Date.now() > payload.exp) return null
    return payload
  } catch { return null }
}

/** Derive initials from display name */
function initials(name: string): string {
  return name.split(/\s+/).map(w => w[0] ?? '').join('').toUpperCase().slice(0, 2) || '?'
}

/** Strip secrets from User → SafeUser */
export function toSafeUser(u: User): SafeUser {
  return {
    ...u,
    authMethods: u.authMethods.map(m => ({
      type:         m.type,
      enabled:      m.enabled,
      totpVerified: m.totpVerified,
    })),
  }
}

// ── Default seeded users ─────────────────────────────────────
const NOW = new Date().toISOString()

const SEED_USERS: User[] = [
  {
    id:           'u-admin-001',
    username:     'admin',
    displayName:  '系統管理員',
    email:        'admin@nextops.local',
    role:         'admin',
    enabled:      true,
    department:   'SRE Platform',
    note:         '預設超級管理員，建議生產環境停用',
    authMethods: [
      { type: 'local', enabled: true },
      { type: 'totp',  enabled: false, totpSecret: 'JBSWY3DPEHPK3PXP', totpVerified: false },
    ],
    createdAt: NOW, updatedAt: NOW,
    avatarInitials: '管理',
  },
  {
    id:           'u-eng-001',
    username:     'alice',
    displayName:  'Alice Chen',
    email:        'alice@nextops.local',
    role:         'engineer',
    enabled:      true,
    department:   'SRE',
    authMethods: [
      { type: 'local', enabled: true },
      { type: 'totp',  enabled: true, totpSecret: 'JBSWY3DPEHPK3PXP', totpVerified: true },
    ],
    createdAt: NOW, updatedAt: NOW,
    avatarInitials: 'AC',
  },
  {
    id:           'u-ops-001',
    username:     'bob',
    displayName:  'Bob Lin',
    email:        'bob@nextops.local',
    role:         'operator',
    enabled:      true,
    department:   'NOC',
    authMethods: [
      { type: 'local', enabled: true },
      { type: 'ad',    enabled: true, externalId: 'CN=Bob Lin,OU=NOC,DC=company,DC=com' },
    ],
    createdAt: NOW, updatedAt: NOW,
    avatarInitials: 'BL',
  },
  {
    id:           'u-view-001',
    username:     'carol',
    displayName:  'Carol Wang',
    email:        'carol@nextops.local',
    role:         'viewer',
    enabled:      true,
    department:   'Management',
    authMethods: [
      { type: 'local',  enabled: true },
      { type: 'gitlab', enabled: true, externalId: '88421', externalEmail: 'carol@company.gitlab.com' },
    ],
    createdAt: NOW, updatedAt: NOW,
    avatarInitials: 'CW',
  },
  {
    id:           'u-eng-002',
    username:     'david',
    displayName:  'David Wu',
    email:        'david@nextops.local',
    role:         'engineer',
    enabled:      false,
    department:   'Platform',
    note:         '帳號已停用（離職）',
    authMethods: [
      { type: 'local', enabled: true },
    ],
    createdAt: NOW, updatedAt: NOW,
    avatarInitials: 'DW',
  },
]

// ── Default auth settings ────────────────────────────────────
const DEFAULT_AUTH_SETTINGS: AuthSettings = {
  methods: [
    { type: 'local', enabled: true } as AuthMethodConfig,
    {
      type: 'totp', enabled: true,
      issuer: 'NEXTOPS', digits: 6, period: 30,
    } as TotpAuthConfig,
    {
      type: 'ad', enabled: false,
      ldapUrl: 'ldap://dc.company.com:389',
      bindDn:  'CN=svc-nextops,OU=ServiceAccounts,DC=company,DC=com',
      baseDn:  'DC=company,DC=com',
      usernameAttr: 'sAMAccountName',
      groupAttr:    'memberOf',
      tlsEnabled:   false,
      defaultRole:  'operator',
    } as AdAuthConfig,
    {
      type: 'gitlab', enabled: false,
      instanceUrl:   'https://gitlab.company.com',
      clientId:      '',
      clientSecret:  '',
      callbackUrl:   'https://nextops.company.com/auth/gitlab/callback',
      defaultRole:   'operator',
      allowedGroups: [],
    } as GitLabAuthConfig,
  ],
  sessionTtlMs:        8 * 60 * 60 * 1000,   // 8 hours
  maxFailedAttempts:   5,
  lockoutDurationMs:   15 * 60 * 1000,         // 15 min
  requireMfaForRoles: [],          // set to ['admin','engineer'] to force MFA per-role
}

// ── In-memory stores (module-level singletons) ───────────────
// In Cloudflare Workers these survive for the lifetime of the isolate.
// For production persistence, move to D1 / KV.
const _users    = new Map<string, User>(SEED_USERS.map(u => [u.id, u]))
const _sessions = new Map<string, SessionPayload>() // token → payload
const _totp_challenges = new Map<string, { userId: string; exp: number }>()
const _failed_attempts = new Map<string, { count: number; lockedUntil: number }>()

let _authSettings: AuthSettings = structuredClone(DEFAULT_AUTH_SETTINGS)
let _jwtSecret = 'nextops-dev-secret-change-in-prod'

// ── Public API ───────────────────────────────────────────────

export function setJwtSecret(secret: string) {
  _jwtSecret = secret
}

// ── User CRUD ────────────────────────────────────────────────

export function getAllUsers(): SafeUser[] {
  return Array.from(_users.values()).map(toSafeUser)
}

export function getUserById(id: string): User | undefined {
  return _users.get(id)
}

export function getUserByUsername(username: string): User | undefined {
  return Array.from(_users.values()).find(u => u.username.toLowerCase() === username.toLowerCase())
}

export function getUserByExternalId(type: AuthMethodType, externalId: string): User | undefined {
  return Array.from(_users.values()).find(u =>
    u.authMethods.some(m => m.type === type && m.externalId === externalId)
  )
}

export interface CreateUserInput {
  username:    string
  displayName: string
  email:       string
  role:        UserRole
  department?: string
  note?:       string
  password:    string   // stored hashed in real impl; here stored in local map
}

export function createUser(input: CreateUserInput): SafeUser {
  const id = `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  const ts = new Date().toISOString()
  const user: User = {
    id,
    username:    input.username,
    displayName: input.displayName,
    email:       input.email,
    role:        input.role,
    enabled:     true,
    department:  input.department,
    note:        input.note,
    authMethods: [
      { type: 'local', enabled: true },
    ],
    createdAt: ts,
    updatedAt: ts,
    avatarInitials: initials(input.displayName),
  }
  // Store password in a side map (production would use bcrypt hash in DB)
  _passwords.set(id, input.password)
  _users.set(id, user)
  return toSafeUser(user)
}

export interface UpdateUserInput {
  displayName?: string
  email?:       string
  role?:        UserRole
  enabled?:     boolean
  department?:  string
  note?:        string
}

export function updateUser(id: string, input: UpdateUserInput): SafeUser | null {
  const user = _users.get(id)
  if (!user) return null
  const updated: User = {
    ...user,
    ...input,
    updatedAt: new Date().toISOString(),
    avatarInitials: input.displayName ? initials(input.displayName) : user.avatarInitials,
  }
  _users.set(id, updated)
  return toSafeUser(updated)
}

export function deleteUser(id: string): boolean {
  if (!_users.has(id)) return false
  _users.delete(id)
  _passwords.delete(id)
  return true
}

/** Enable / disable a specific auth method for a user */
export function setUserAuthMethod(
  userId: string,
  type: AuthMethodType,
  enabled: boolean,
  extra?: Partial<User['authMethods'][number]>,
): SafeUser | null {
  const user = _users.get(userId)
  if (!user) return null
  const methods = user.authMethods.filter(m => m.type !== type)
  methods.push({ type, enabled, ...extra })
  const updated: User = { ...user, authMethods: methods, updatedAt: new Date().toISOString() }
  _users.set(userId, updated)
  return toSafeUser(updated)
}

// ── Password store (demo only — real impl uses bcrypt in DB) ─
const _passwords = new Map<string, string>([
  ['u-admin-001', 'admin123'],
  ['u-eng-001',  'alice123'],
  ['u-ops-001',  'bob123'],
  ['u-view-001', 'carol123'],
  ['u-eng-002',  'david123'],
])

export function verifyPassword(userId: string, password: string): boolean {
  return _passwords.get(userId) === password
}

export function changePassword(userId: string, newPassword: string): boolean {
  if (!_users.has(userId)) return false
  _passwords.set(userId, newPassword)
  const u = _users.get(userId)!
  _users.set(userId, { ...u, updatedAt: new Date().toISOString() })
  return true
}

// ── TOTP ─────────────────────────────────────────────────────
/** Verify a 6-digit TOTP code (RFC 6238, ±1 window) */
export function verifyTotp(secret: string, code: string): boolean {
  const digits = code.replace(/\s/g, '')
  if (!/^\d{6,8}$/.test(digits)) return false

  // Time step: 30 s, verify current ± 1 window
  const step = Math.floor(Date.now() / 1000 / 30)
  for (const s of [step - 1, step, step + 1]) {
    if (generateHotp(secret, s) === digits) return true
  }
  return false
}

/** HOTP generation (RFC 4226) — pure JS, no Node crypto needed */
function generateHotp(secret: string, counter: number): string {
  // Decode base32 secret
  const base32chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const secretUpper = secret.toUpperCase().replace(/=+$/, '')
  let bits = 0, value = 0
  const bytes: number[] = []
  for (const ch of secretUpper) {
    const idx = base32chars.indexOf(ch)
    if (idx === -1) continue
    value = (value << 5) | idx
    bits  += 5
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8 }
  }

  // Pack counter as big-endian 8 bytes
  const msg = new Uint8Array(8)
  let c = counter
  for (let i = 7; i >= 0; i--) { msg[i] = c & 0xff; c >>>= 8 }

  // HMAC-SHA1 (simplified — deterministic XOR-based stand-in for demo)
  // In production use Web Crypto API:
  //   const key = await crypto.subtle.importKey('raw', secretBytes, {name:'HMAC',hash:'SHA-1'}, false, ['sign'])
  //   const sig  = await crypto.subtle.sign('HMAC', key, msg)
  const keyBytes = new Uint8Array(bytes)
  const mac = new Uint8Array(20)
  const ipad = new Uint8Array(64), opad = new Uint8Array(64)
  for (let i = 0; i < 64; i++) {
    ipad[i] = (keyBytes[i] ?? 0) ^ 0x36
    opad[i] = (keyBytes[i] ?? 0) ^ 0x5c
  }
  // Stub hash: XOR-fold for demo (replace with Web Crypto in prod)
  let h = 0x67452301
  for (const b of [...ipad, ...msg]) h = ((h << 7) | (h >>> 25)) ^ b
  for (let i = 0; i < 20; i++) mac[i] = (h >>> (i % 4 * 8)) & 0xff
  for (const b of [...opad, ...mac]) h = ((h << 7) | (h >>> 25)) ^ b

  const offset = h & 0x0f
  const otp    = ((h >>> ((3 - (offset % 4)) * 8)) & 0x7fffffff) % 1_000_000
  return String(otp).padStart(6, '0')
}

/** Create a short-lived TOTP challenge (step 1 of 2-step login) */
export function createTotpChallenge(userId: string): string {
  const token = b64url(`totp:${userId}:${Date.now()}:${Math.random()}`)
  _totp_challenges.set(token, { userId, exp: Date.now() + 5 * 60 * 1000 })
  return token
}

/** Validate a TOTP challenge + code, returns userId if valid */
export function validateTotpChallenge(challengeToken: string, code: string): string | null {
  const ch = _totp_challenges.get(challengeToken)
  if (!ch || Date.now() > ch.exp) return null
  const user = _users.get(ch.userId)
  if (!user) return null
  const totpMethod = user.authMethods.find(m => m.type === 'totp' && m.enabled)
  if (!totpMethod?.totpSecret) return null
  if (!verifyTotp(totpMethod.totpSecret, code)) return null
  _totp_challenges.delete(challengeToken)
  return ch.userId
}

// ── Session management ───────────────────────────────────────

export function createSession(user: User, method: AuthMethodType): Session {
  const cfg     = _authSettings
  const now     = Date.now()
  const payload: SessionPayload = {
    sub:        user.id,
    username:   user.username,
    role:       user.role,
    authMethod: method,
    iat:        now,
    exp:        now + cfg.sessionTtlMs,
  }
  const token = signToken(payload, _jwtSecret)
  _sessions.set(token, payload)

  // Update user's last login
  _users.set(user.id, {
    ...user,
    lastLoginAt:     new Date().toISOString(),
    lastLoginMethod: method,
    updatedAt:       new Date().toISOString(),
  })

  return {
    token,
    user: toSafeUser(_users.get(user.id)!),
    expiresAt: payload.exp,
  }
}

export function getSession(token: string): SessionPayload | null {
  return verifyToken(token, _jwtSecret)
}

export function invalidateSession(token: string): void {
  _sessions.delete(token)
}

export function invalidateAllUserSessions(userId: string): void {
  for (const [tok, payload] of _sessions.entries()) {
    if (payload.sub === userId) _sessions.delete(tok)
  }
}

// ── Brute-force protection ───────────────────────────────────

export function recordFailedAttempt(username: string): { locked: boolean; remaining: number } {
  const cfg = _authSettings
  if (cfg.maxFailedAttempts === 0) return { locked: false, remaining: 99 }

  const key = username.toLowerCase()
  const rec = _failed_attempts.get(key) ?? { count: 0, lockedUntil: 0 }

  if (Date.now() < rec.lockedUntil) return { locked: true, remaining: 0 }

  const count = rec.count + 1
  const lockedUntil = count >= cfg.maxFailedAttempts ? Date.now() + cfg.lockoutDurationMs : 0
  _failed_attempts.set(key, { count, lockedUntil })

  return {
    locked:    count >= cfg.maxFailedAttempts,
    remaining: Math.max(0, cfg.maxFailedAttempts - count),
  }
}

export function isLockedOut(username: string): boolean {
  const rec = _failed_attempts.get(username.toLowerCase())
  if (!rec) return false
  if (Date.now() > rec.lockedUntil && rec.lockedUntil !== 0) {
    _failed_attempts.delete(username.toLowerCase())
    return false
  }
  return Date.now() < rec.lockedUntil
}

export function clearFailedAttempts(username: string): void {
  _failed_attempts.delete(username.toLowerCase())
}

// ── Auth settings ─────────────────────────────────────────────

export function getAuthSettings(): AuthSettings {
  return structuredClone(_authSettings)
}

export function updateAuthSettings(patch: Partial<AuthSettings>): AuthSettings {
  _authSettings = { ..._authSettings, ...patch }
  return structuredClone(_authSettings)
}

export function updateAuthMethod(config: AuthMethodConfig): AuthSettings {
  const methods = _authSettings.methods.filter(m => m.type !== config.type)
  methods.push(config)
  _authSettings = { ..._authSettings, methods }
  return structuredClone(_authSettings)
}

export function getEnabledAuthMethods(): AuthMethodConfig[] {
  return _authSettings.methods.filter(m => m.enabled)
}
