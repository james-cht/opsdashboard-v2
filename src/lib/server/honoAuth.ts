// ============================================================
// NEXTOPS v2 – Hono Auth Router (server-side)
// Adapted from auth.ts for SvelteKit server routes
// ============================================================
import { Hono } from 'hono'
import { handleLogin, handleTotpChallenge, getGitLabRedirectUrl } from './authAdapter'
import {
  getSession, invalidateSession, invalidateAllUserSessions,
  getAllUsers, getUserById, createUser, updateUser, deleteUser,
  setUserAuthMethod, changePassword,
  getAuthSettings, updateAuthMethod, updateAuthSettings,
  toSafeUser, getUserByUsername,
} from './authStore'
import type { UserRole, AuthMethodType, AuthMethodConfig, LoginRequest } from '$lib/types/auth'
import { ROLE_PERMISSIONS } from '$lib/types/auth'

// ── Response helpers ─────────────────────────────────────────
const ok  = <T>(data: T) => ({ ok: true, data, timestamp: new Date().toISOString() })
const fail = (error: string, code = 400) => ({ ok: false, error, code, timestamp: new Date().toISOString() })

// ── Router ────────────────────────────────────────────────────
export const authRouter = new Hono().basePath('/auth')

// ── Auth middleware ───────────────────────────────────────────
const ORDER: UserRole[] = ['viewer', 'operator', 'engineer', 'admin']
function requireAuth(minRole: UserRole = 'viewer') {
  return async (c: any, next: () => Promise<void>) => {
    const authHeader = c.req.header('Authorization') ?? ''
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : c.req.header('X-Session-Token') ?? ''
    if (!token) return c.json(fail('未登入，請先驗證身份', 401), 401)
    const session = getSession(token)
    if (!session) return c.json(fail('Session 已過期，請重新登入', 401), 401)
    if (ORDER.indexOf(session.role) < ORDER.indexOf(minRole)) {
      return c.json(fail(`權限不足（需要 ${minRole} 以上）`, 403), 403)
    }
    c.set('session', session)
    await next()
  }
}

// ── § 1  AUTHENTICATION ──────────────────────────────────────
authRouter.post('/login', async (c) => {
  let body: LoginRequest
  try { body = await c.req.json<LoginRequest>() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  if (!body.method) return c.json(fail('method 必填', 400), 400)
  const result = await handleLogin(body)
  if (!result.ok) return c.json(result, (result as any).code ?? 401)
  return c.json(result, 200)
})

authRouter.post('/totp', async (c) => {
  let body: { challengeToken?: string; code?: string }
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  if (!body.challengeToken || !body.code) return c.json(fail('challengeToken 和 code 必填', 400), 400)
  const result = await handleTotpChallenge(body.challengeToken, body.code)
  if (!result.ok) return c.json(result, (result as any).code ?? 401)
  return c.json(result, 200)
})

authRouter.get('/gitlab', (c) => {
  const state = Math.random().toString(36).slice(2)
  const url = getGitLabRedirectUrl(state)
  if (!url) return c.json(fail('GitLab 登入功能未啟用', 403), 403)
  return c.redirect(url)
})

authRouter.get('/gitlab/callback', async (c) => {
  const code = c.req.query('code')
  const state = c.req.query('state') ?? ''
  const error = c.req.query('error')
  if (error) return c.html(`<script>window.opener?.postMessage({type:'gitlab_error',error:'${error}'},'*');window.close()</script>`)
  if (!code) return c.json(fail('GitLab callback 缺少 code', 400), 400)
  const result = await handleLogin({ method: 'gitlab', gitlabCode: code, state })
  const payload = JSON.stringify(result)
  return c.html(`<script>
    try { window.opener.postMessage({type:'gitlab_callback',payload:${payload}},'*') }
    catch(e) { document.body.innerText = 'GitLab 登入完成，請關閉此視窗' }
    window.close()
  </script>`)
})

authRouter.post('/logout', requireAuth(), async (c) => {
  const authHeader = c.req.header('Authorization') ?? ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : c.req.header('X-Session-Token') ?? ''
  invalidateSession(token)
  return c.json(ok({ message: '已成功登出' }))
})

authRouter.get('/me', requireAuth(), (c) => {
  const session = c.get('session') as any
  const user = getUserById(session.sub)
  if (!user) return c.json(fail('使用者不存在', 404), 404)
  return c.json(ok({
    user: toSafeUser(user), role: session.role, authMethod: session.authMethod,
    expiresAt: session.exp,
    permissions: ROLE_PERMISSIONS[session.role as UserRole] ?? [],
  }))
})

// ── § 2  USER MANAGEMENT ─────────────────────────────────────
authRouter.get('/users', requireAuth('admin'), (c) => c.json(ok(getAllUsers())))

authRouter.get('/users/:id', requireAuth('admin'), (c) => {
  const user = getUserById(c.req.param('id'))
  if (!user) return c.json(fail('使用者不存在', 404), 404)
  return c.json(ok(toSafeUser(user)))
})

authRouter.post('/users', requireAuth('admin'), async (c) => {
  let body: { username: string; displayName: string; email: string; role: UserRole; department?: string; note?: string; password: string }
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  const required = ['username', 'displayName', 'email', 'role', 'password'] as const
  for (const k of required) { if (!body[k]) return c.json(fail(`${k} 必填`), 400) }
  if (getUserByUsername(body.username)) return c.json(fail('使用者名稱已存在', 409), 409)
  const user = createUser(body)
  return c.json(ok(user), 201)
})

authRouter.patch('/users/:id', requireAuth('admin'), async (c) => {
  const id = c.req.param('id')
  let body: { displayName?: string; email?: string; role?: UserRole; enabled?: boolean; department?: string; note?: string }
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  const updated = updateUser(id, body)
  if (!updated) return c.json(fail('使用者不存在', 404), 404)
  return c.json(ok(updated))
})

authRouter.delete('/users/:id', requireAuth('admin'), (c) => {
  const session = c.get('session') as any
  const id = c.req.param('id')
  if (id === session.sub) return c.json(fail('無法刪除自己的帳號', 400), 400)
  invalidateAllUserSessions(id)
  const success = deleteUser(id)
  if (!success) return c.json(fail('使用者不存在', 404), 404)
  return c.json(ok({ deleted: id }))
})

authRouter.post('/users/:id/password', requireAuth('operator'), async (c) => {
  const session = c.get('session') as any
  const id = c.req.param('id')
  if (id !== session.sub && session.role !== 'admin') return c.json(fail('權限不足', 403), 403)
  let body: { newPassword: string }
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  if (!body.newPassword || body.newPassword.length < 6) return c.json(fail('密碼至少 6 個字元', 400), 400)
  const success = changePassword(id, body.newPassword)
  if (!success) return c.json(fail('使用者不存在', 404), 404)
  return c.json(ok({ message: '密碼已更新' }))
})

authRouter.patch('/users/:id/methods/:type', requireAuth('admin'), async (c) => {
  const id = c.req.param('id')
  const type = c.req.param('type') as AuthMethodType
  let body: { enabled: boolean; [k: string]: unknown }
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  const VALID: AuthMethodType[] = ['local', 'totp', 'ad', 'gitlab']
  if (!VALID.includes(type)) return c.json(fail('未知的認證類型', 400), 400)
  if (type === 'local' && !body.enabled) {
    const user = getUserById(id)
    if (user?.role === 'admin') {
      const admins = getAllUsers().filter(u => u.role === 'admin' && u.enabled)
      if (admins.length <= 1) return c.json(fail('無法停用唯一管理員的帳密登入', 400), 400)
    }
  }
  const updated = setUserAuthMethod(id, type, Boolean(body.enabled), body as any)
  if (!updated) return c.json(fail('使用者不存在', 404), 404)
  return c.json(ok(updated))
})

authRouter.post('/users/:id/force-logout', requireAuth('admin'), (c) => {
  invalidateAllUserSessions(c.req.param('id'))
  return c.json(ok({ message: `已強制登出使用者 ${c.req.param('id')} 的所有 Session` }))
})

// ── § 3  AUTH SETTINGS ───────────────────────────────────────
authRouter.get('/settings', requireAuth('admin'), (c) => {
  const settings = getAuthSettings()
  const masked = {
    ...settings,
    methods: settings.methods.map(m => {
      if (m.type === 'gitlab') return { ...m, clientSecret: m.clientSecret ? '••••••••' : '' }
      return m
    }),
  }
  return c.json(ok(masked))
})

authRouter.patch('/settings/method', requireAuth('admin'), async (c) => {
  let body: AuthMethodConfig
  try { body = await c.req.json<AuthMethodConfig>() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  if (!body.type) return c.json(fail('type 必填', 400), 400)
  if (body.type === 'local' && !(body as any).enabled) return c.json(fail('帳密登入（local）不可停用', 400), 400)
  const updated = updateAuthMethod(body)
  return c.json(ok({ message: `${body.type} 設定已更新`, settings: updated }))
})

authRouter.patch('/settings/general', requireAuth('admin'), async (c) => {
  let body: { sessionTtlMs?: number; maxFailedAttempts?: number; lockoutDurationMs?: number; requireMfaForRoles?: UserRole[] }
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  const updated = updateAuthSettings(body)
  return c.json(ok({ message: '通用設定已更新', settings: updated }))
})

authRouter.get('/methods', (c) => {
  const settings = getAuthSettings()
  const publicMethods = settings.methods
    .filter(m => m.enabled)
    .map(m => {
      if (m.type === 'gitlab') return { type: m.type, instanceUrl: m.instanceUrl }
      return { type: m.type }
    })
  return c.json(ok(publicMethods))
})
