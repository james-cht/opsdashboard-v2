// ============================================================
// NEXTOPS v2 – Auth Store (DB-backed)
// All state persists in PostgreSQL (production) or SQLite (standalone).
// Replaces the in-memory Map singletons from v1.
// ============================================================
import bcrypt from 'bcryptjs'
import { getDb } from './db/index.js'
import type {
  User, SafeUser, AuthSettings, Session, SessionPayload,
  UserRole, AuthMethodType, AuthMethodConfig,
} from '$lib/types/auth'

const BCRYPT_ROUNDS = 10

// ── Token helpers (same pseudo-JWT as before) ─────────────────
function b64url(s: string) { return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'') }
function b64urlDecode(s: string) { return atob(s.replace(/-/g,'+').replace(/_/g,'/')) }

function signToken(payload: SessionPayload, secret: string): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body   = b64url(JSON.stringify(payload))
  let sig = 0
  const src = body + secret
  for (let i = 0; i < src.length; i++) sig = ((sig << 5) - sig + src.charCodeAt(i)) | 0
  return `${header}.${body}.${b64url(String(sig >>> 0))}`
}

function verifyToken(token: string, secret: string): SessionPayload | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const payload = JSON.parse(b64urlDecode(parts[1])) as SessionPayload
    if (signToken(payload, secret) !== token) return null
    if (Date.now() > payload.exp) return null
    return payload
  } catch { return null }
}

function initials(name: string): string {
  return name.split(/\s+/).map(w => w[0] ?? '').join('').toUpperCase().slice(0, 2) || '?'
}

let _jwtSecret = process.env.JWT_SECRET ?? 'nextops-dev-secret-change-in-prod'
export function setJwtSecret(secret: string) { _jwtSecret = secret }

// ── Row → User mapping ────────────────────────────────────────
interface UserRow {
  id: string; username: string; display_name: string; email: string
  role: string; enabled: number; department: string | null; note: string | null
  avatar_initials: string; last_login_at: string | null; last_login_method: string | null
  created_at: string; updated_at: string
}
interface AuthMethodRow {
  user_id: string; type: string; enabled: number
  totp_secret: string | null; totp_verified: number
  external_id: string | null; external_email: string | null
}

function rowToUser(row: UserRow, methods: AuthMethodRow[]): User {
  return {
    id:           row.id,
    username:     row.username,
    displayName:  row.display_name,
    email:        row.email,
    role:         row.role as UserRole,
    enabled:      row.enabled === 1,
    department:   row.department ?? undefined,
    note:         row.note ?? undefined,
    avatarInitials: row.avatar_initials,
    lastLoginAt:  row.last_login_at ?? undefined,
    lastLoginMethod: row.last_login_method as AuthMethodType ?? undefined,
    createdAt:    row.created_at,
    updatedAt:    row.updated_at,
    authMethods:  methods.map(m => ({
      type:         m.type as AuthMethodType,
      enabled:      m.enabled === 1,
      totpSecret:   m.totp_secret ?? undefined,
      totpVerified: m.totp_verified === 1,
      externalId:   m.external_id ?? undefined,
      externalEmail: m.external_email ?? undefined,
    })),
  }
}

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

async function loadUserWithMethods(id: string): Promise<User | undefined> {
  const db = await getDb()
  const rows = await db.query<UserRow>('SELECT * FROM users WHERE id = ?', [id])
  if (!rows.length) return undefined
  const methods = await db.query<AuthMethodRow>('SELECT * FROM user_auth_methods WHERE user_id = ?', [id])
  return rowToUser(rows[0], methods)
}

// ── User CRUD ─────────────────────────────────────────────────

export async function getAllUsers(): Promise<SafeUser[]> {
  const db = await getDb()
  const users = await db.query<UserRow>('SELECT * FROM users ORDER BY created_at')
  const allMethods = await db.query<AuthMethodRow>('SELECT * FROM user_auth_methods')
  return users.map(u => toSafeUser(rowToUser(u, allMethods.filter(m => m.user_id === u.id))))
}

export async function getUserById(id: string): Promise<User | undefined> {
  return loadUserWithMethods(id)
}

export async function getUserByUsername(username: string): Promise<User | undefined> {
  const db = await getDb()
  const rows = await db.query<UserRow>('SELECT * FROM users WHERE LOWER(username) = LOWER(?)', [username])
  if (!rows.length) return undefined
  const methods = await db.query<AuthMethodRow>('SELECT * FROM user_auth_methods WHERE user_id = ?', [rows[0].id])
  return rowToUser(rows[0], methods)
}

export async function getUserByExternalId(type: AuthMethodType, externalId: string): Promise<User | undefined> {
  const db = await getDb()
  const m = await db.query<AuthMethodRow>('SELECT * FROM user_auth_methods WHERE type = ? AND external_id = ?', [type, externalId])
  if (!m.length) return undefined
  return loadUserWithMethods(m[0].user_id)
}

export interface CreateUserInput {
  username: string; displayName: string; email: string
  role: UserRole; department?: string; note?: string; password: string
}

export async function createUser(input: CreateUserInput): Promise<SafeUser> {
  const db = await getDb()
  const id = `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  const ts = new Date().toISOString()
  const hash = await bcrypt.hash(input.password, BCRYPT_ROUNDS)
  const avt = initials(input.displayName)

  await db.exec(
    `INSERT INTO users (id,username,display_name,email,role,enabled,department,note,avatar_initials,created_at,updated_at)
     VALUES (?,?,?,?,?,1,?,?,?,?,?)`,
    [id, input.username, input.displayName, input.email, input.role,
     input.department ?? null, input.note ?? null, avt, ts, ts]
  )
  await db.exec(
    `INSERT INTO user_passwords (user_id,hash,updated_at) VALUES (?,?,?)`,
    [id, hash, ts]
  )
  await db.exec(
    `INSERT INTO user_auth_methods (user_id,type,enabled) VALUES (?,?,1)`,
    [id, 'local']
  )
  return toSafeUser((await loadUserWithMethods(id))!)
}

export interface UpdateUserInput {
  displayName?: string; email?: string; role?: UserRole
  enabled?: boolean; department?: string; note?: string
}

export async function updateUser(id: string, input: UpdateUserInput): Promise<SafeUser | null> {
  const db = await getDb()
  const user = await loadUserWithMethods(id)
  if (!user) return null
  const ts = new Date().toISOString()
  const dn = input.displayName ?? user.displayName
  await db.exec(
    `UPDATE users SET display_name=?,email=?,role=?,enabled=?,department=?,note=?,avatar_initials=?,updated_at=? WHERE id=?`,
    [dn, input.email ?? user.email, input.role ?? user.role,
     (input.enabled ?? user.enabled) ? 1 : 0,
     input.department ?? user.department ?? null,
     input.note ?? user.note ?? null,
     initials(dn), ts, id]
  )
  return toSafeUser((await loadUserWithMethods(id))!)
}

export async function deleteUser(id: string): Promise<boolean> {
  const db = await getDb()
  const n = await db.exec('DELETE FROM users WHERE id = ?', [id])
  return n > 0
}

export async function setUserAuthMethod(
  userId: string, type: AuthMethodType, enabled: boolean,
  extra?: Partial<{ totpSecret: string; totpVerified: boolean; externalId: string; externalEmail: string }>
): Promise<SafeUser | null> {
  const db = await getDb()
  await db.exec(
    `INSERT INTO user_auth_methods (user_id,type,enabled,totp_secret,totp_verified,external_id,external_email)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(user_id,type) DO UPDATE SET
       enabled=excluded.enabled, totp_secret=excluded.totp_secret,
       totp_verified=excluded.totp_verified, external_id=excluded.external_id,
       external_email=excluded.external_email`,
    [userId, type, enabled ? 1 : 0,
     extra?.totpSecret ?? null, extra?.totpVerified ? 1 : 0,
     extra?.externalId ?? null, extra?.externalEmail ?? null]
  )
  return toSafeUser((await loadUserWithMethods(userId))!)
}

// ── Passwords ─────────────────────────────────────────────────

export async function verifyPassword(userId: string, password: string): Promise<boolean> {
  const db = await getDb()
  const rows = await db.query<{ hash: string }>('SELECT hash FROM user_passwords WHERE user_id = ?', [userId])
  if (!rows.length) return false
  return bcrypt.compare(password, rows[0].hash)
}

export async function changePassword(userId: string, newPassword: string): Promise<boolean> {
  const db = await getDb()
  const hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS)
  const ts = new Date().toISOString()
  const n = await db.exec(
    `UPDATE user_passwords SET hash=?,updated_at=? WHERE user_id=?`,
    [hash, ts, userId]
  )
  if (n > 0) await db.exec('UPDATE users SET updated_at=? WHERE id=?', [ts, userId])
  return n > 0
}

// ── TOTP ──────────────────────────────────────────────────────

export function verifyTotp(secret: string, code: string): boolean {
  const digits = code.replace(/\s/g, '')
  if (!/^\d{6,8}$/.test(digits)) return false
  const step = Math.floor(Date.now() / 1000 / 30)
  for (const s of [step - 1, step, step + 1]) {
    if (generateHotp(secret, s) === digits) return true
  }
  return false
}

function generateHotp(secret: string, counter: number): string {
  const base32chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const secretUpper = secret.toUpperCase().replace(/=+$/, '')
  let bits = 0, value = 0
  const bytes: number[] = []
  for (const ch of secretUpper) {
    const idx = base32chars.indexOf(ch)
    if (idx === -1) continue
    value = (value << 5) | idx; bits += 5
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8 }
  }
  const msg = new Uint8Array(8)
  let c = counter
  for (let i = 7; i >= 0; i--) { msg[i] = c & 0xff; c >>>= 8 }
  const keyBytes = new Uint8Array(bytes)
  const mac = new Uint8Array(20)
  const ipad = new Uint8Array(64), opad = new Uint8Array(64)
  for (let i = 0; i < 64; i++) { ipad[i] = (keyBytes[i] ?? 0) ^ 0x36; opad[i] = (keyBytes[i] ?? 0) ^ 0x5c }
  let h = 0x67452301
  for (const b of [...ipad, ...msg]) h = ((h << 7) | (h >>> 25)) ^ b
  for (let i = 0; i < 20; i++) mac[i] = (h >>> (i % 4 * 8)) & 0xff
  for (const b of [...opad, ...mac]) h = ((h << 7) | (h >>> 25)) ^ b
  const otp = ((h >>> ((3 - (h & 0x0f) % 4) * 8)) & 0x7fffffff) % 1_000_000
  return String(otp).padStart(6, '0')
}

export async function createTotpChallenge(userId: string): Promise<string> {
  const db = await getDb()
  const token = b64url(`totp:${userId}:${Date.now()}:${Math.random()}`)
  const exp = Date.now() + 5 * 60 * 1000
  await db.exec('INSERT INTO totp_challenges (token,user_id,exp) VALUES (?,?,?)', [token, userId, exp])
  // Prune expired
  await db.exec('DELETE FROM totp_challenges WHERE exp < ?', [Date.now()])
  return token
}

export async function validateTotpChallenge(challengeToken: string, code: string): Promise<string | null> {
  const db = await getDb()
  const rows = await db.query<{ user_id: string; exp: number }>(
    'SELECT user_id,exp FROM totp_challenges WHERE token = ?', [challengeToken]
  )
  if (!rows.length || Date.now() > rows[0].exp) return null
  const user = await loadUserWithMethods(rows[0].user_id)
  if (!user) return null
  const totpMethod = user.authMethods.find(m => m.type === 'totp' && m.enabled)
  if (!totpMethod?.totpSecret) return null
  if (!verifyTotp(totpMethod.totpSecret, code)) return null
  await db.exec('DELETE FROM totp_challenges WHERE token = ?', [challengeToken])
  return user.id
}

// ── Sessions ──────────────────────────────────────────────────

export async function createSession(user: User, method: AuthMethodType): Promise<Session> {
  const db = await getDb()
  const settings = await getAuthSettings()
  const now = Date.now()
  const payload: SessionPayload = {
    sub: user.id, username: user.username, role: user.role,
    authMethod: method, iat: now, exp: now + settings.sessionTtlMs,
  }
  const token = signToken(payload, _jwtSecret)
  await db.exec(
    `INSERT INTO sessions (token,user_id,username,role,auth_method,iat,exp) VALUES (?,?,?,?,?,?,?)`,
    [token, user.id, user.username, user.role, method, now, payload.exp]
  )
  // Update last login
  const ts = new Date().toISOString()
  await db.exec(
    'UPDATE users SET last_login_at=?,last_login_method=?,updated_at=? WHERE id=?',
    [ts, method, ts, user.id]
  )
  // Prune expired sessions
  await db.exec('DELETE FROM sessions WHERE exp < ?', [Date.now()])
  return { token, user: toSafeUser((await loadUserWithMethods(user.id))!), expiresAt: payload.exp }
}

export function getSession(token: string): SessionPayload | null {
  return verifyToken(token, _jwtSecret)
}

export async function invalidateSession(token: string): Promise<void> {
  const db = await getDb()
  await db.exec('DELETE FROM sessions WHERE token = ?', [token])
}

export async function invalidateAllUserSessions(userId: string): Promise<void> {
  const db = await getDb()
  await db.exec('DELETE FROM sessions WHERE user_id = ?', [userId])
}

// ── Brute-force protection ────────────────────────────────────

export async function recordFailedAttempt(username: string): Promise<{ locked: boolean; remaining: number }> {
  const db = await getDb()
  const settings = await getAuthSettings()
  if (settings.maxFailedAttempts === 0) return { locked: false, remaining: 99 }

  const key = username.toLowerCase()
  const rows = await db.query<{ count: number; locked_until: number }>(
    'SELECT count,locked_until FROM login_attempts WHERE username_key = ?', [key]
  )
  const rec = rows[0] ?? { count: 0, locked_until: 0 }
  if (Date.now() < rec.locked_until) return { locked: true, remaining: 0 }

  const count = rec.count + 1
  const lockedUntil = count >= settings.maxFailedAttempts ? Date.now() + settings.lockoutDurationMs : 0
  await db.exec(
    `INSERT INTO login_attempts (username_key,count,locked_until) VALUES (?,?,?)
     ON CONFLICT(username_key) DO UPDATE SET count=excluded.count, locked_until=excluded.locked_until`,
    [key, count, lockedUntil]
  )
  return { locked: count >= settings.maxFailedAttempts, remaining: Math.max(0, settings.maxFailedAttempts - count) }
}

export async function isLockedOut(username: string): Promise<boolean> {
  const db = await getDb()
  const rows = await db.query<{ locked_until: number }>(
    'SELECT locked_until FROM login_attempts WHERE username_key = ?', [username.toLowerCase()]
  )
  if (!rows.length || rows[0].locked_until === 0) return false
  if (Date.now() > rows[0].locked_until) {
    await db.exec('DELETE FROM login_attempts WHERE username_key = ?', [username.toLowerCase()])
    return false
  }
  return true
}

export async function clearFailedAttempts(username: string): Promise<void> {
  const db = await getDb()
  await db.exec('DELETE FROM login_attempts WHERE username_key = ?', [username.toLowerCase()])
}

// ── Auth settings ─────────────────────────────────────────────

interface AuthSettingsRow {
  methods_json: string; session_ttl_ms: number; max_failed: number
  lockout_ms: number; require_mfa_roles: string
}

export async function getAuthSettings(): Promise<AuthSettings> {
  const db = await getDb()
  const rows = await db.query<AuthSettingsRow>('SELECT * FROM auth_settings WHERE id = 1')
  if (!rows.length) {
    return {
      methods: [{ type: 'local', enabled: true }] as AuthMethodConfig[],
      sessionTtlMs: 28800000, maxFailedAttempts: 5,
      lockoutDurationMs: 900000, requireMfaForRoles: [],
    }
  }
  const r = rows[0]
  return {
    methods:           JSON.parse(r.methods_json) as AuthMethodConfig[],
    sessionTtlMs:      r.session_ttl_ms,
    maxFailedAttempts: r.max_failed,
    lockoutDurationMs: r.lockout_ms,
    requireMfaForRoles: JSON.parse(r.require_mfa_roles),
  }
}

export async function updateAuthSettings(patch: Partial<AuthSettings>): Promise<AuthSettings> {
  const db = await getDb()
  const current = await getAuthSettings()
  const merged = { ...current, ...patch }
  await db.exec(
    `INSERT INTO auth_settings (id,methods_json,session_ttl_ms,max_failed,lockout_ms,require_mfa_roles)
     VALUES (1,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET
       methods_json=excluded.methods_json, session_ttl_ms=excluded.session_ttl_ms,
       max_failed=excluded.max_failed, lockout_ms=excluded.lockout_ms,
       require_mfa_roles=excluded.require_mfa_roles`,
    [JSON.stringify(merged.methods), merged.sessionTtlMs, merged.maxFailedAttempts,
     merged.lockoutDurationMs, JSON.stringify(merged.requireMfaForRoles)]
  )
  return merged
}

export async function updateAuthMethod(config: AuthMethodConfig): Promise<AuthSettings> {
  const current = await getAuthSettings()
  const methods = current.methods.filter(m => m.type !== config.type)
  methods.push(config)
  return updateAuthSettings({ methods })
}

export async function getEnabledAuthMethods(): Promise<AuthMethodConfig[]> {
  const settings = await getAuthSettings()
  return settings.methods.filter(m => m.enabled)
}

// ── Audit log ─────────────────────────────────────────────────

export interface AuditEntry {
  userId?: string; username?: string; action: string
  targetId?: string; details?: unknown; ip?: string; result?: 'ok' | 'fail'
}

export async function writeAuditLog(entry: AuditEntry): Promise<void> {
  const db = await getDb()
  await db.exec(
    `INSERT INTO audit_log (ts,user_id,username,action,target_id,details,ip,result)
     VALUES (?,?,?,?,?,?,?,?)`,
    [new Date().toISOString(), entry.userId ?? null, entry.username ?? null,
     entry.action, entry.targetId ?? null,
     entry.details ? JSON.stringify(entry.details) : null,
     entry.ip ?? null, entry.result ?? 'ok']
  )
}

export async function getAuditLog(limit = 200, offset = 0): Promise<unknown[]> {
  const db = await getDb()
  return db.query(
    'SELECT * FROM audit_log ORDER BY ts DESC LIMIT ? OFFSET ?', [limit, offset]
  )
}
