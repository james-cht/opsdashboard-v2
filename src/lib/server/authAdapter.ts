// ============================================================
// NEXTOPS v2 – Auth Adapter (fully async, DB-backed)
// ============================================================
import type {
  LoginRequest, LoginResponse, AuthMethodConfig,
  AdAuthConfig, GitLabAuthConfig,
} from '$lib/types/auth'
import {
  getUserByUsername, getUserByExternalId,
  verifyPassword, createSession,
  createTotpChallenge, validateTotpChallenge,
  isLockedOut, recordFailedAttempt, clearFailedAttempts,
  getEnabledAuthMethods, getAuthSettings,
  verifyTotp, writeAuditLog,
} from './authStore'

// ── Local + optional TOTP ─────────────────────────────────────
async function localLogin(username: string, password: string, totpCode?: string): Promise<LoginResponse> {
  if (await isLockedOut(username))
    return { ok: false, error: '帳號已鎖定，請 15 分鐘後再試', code: 423 }

  const user = await getUserByUsername(username)
  if (!user || !user.enabled) {
    await recordFailedAttempt(username)
    await writeAuditLog({ username, action: 'auth.login', result: 'fail', details: { method: 'local', reason: 'user_not_found' } })
    return { ok: false, error: '帳號或密碼錯誤', code: 401 }
  }

  const localMethod = user.authMethods.find(m => m.type === 'local' && m.enabled)
  if (!localMethod) return { ok: false, error: '此帳號未啟用帳密登入', code: 403 }

  if (!await verifyPassword(user.id, password)) {
    const { locked, remaining } = await recordFailedAttempt(username)
    await writeAuditLog({ userId: user.id, username, action: 'auth.login', result: 'fail', details: { method: 'local', reason: 'bad_password' } })
    if (locked) return { ok: false, error: '密碼錯誤次數過多，帳號已暫時鎖定', code: 423 }
    return { ok: false, error: `帳號或密碼錯誤（剩餘 ${remaining} 次）`, code: 401 }
  }

  // Check TOTP requirement
  const totpMethod  = user.authMethods.find(m => m.type === 'totp' && m.enabled && m.totpVerified)
  const settings    = await getAuthSettings()
  const mfaRequired = totpMethod || settings.requireMfaForRoles.includes(user.role)

  if (mfaRequired) {
    if (!totpCode) {
      const challengeToken = await createTotpChallenge(user.id)
      return { ok: true, requireTotp: true, challengeToken }
    }
    // Inline TOTP check
    if (!totpMethod?.totpSecret || !verifyTotp(totpMethod.totpSecret, totpCode)) {
      await recordFailedAttempt(username)
      await writeAuditLog({ userId: user.id, username, action: 'auth.totp', result: 'fail' })
      return { ok: false, error: '雙因素驗證碼錯誤', code: 401 }
    }
  }

  await clearFailedAttempts(username)
  const session = await createSession(user, 'local')
  await writeAuditLog({ userId: user.id, username, action: 'auth.login', result: 'ok', details: { method: 'local' } })
  return { ok: true, session }
}

// ── TOTP step-2 ───────────────────────────────────────────────
async function totpChallengeLogin(challengeToken: string, code: string): Promise<LoginResponse> {
  const userId = await validateTotpChallenge(challengeToken, code)
  if (!userId) return { ok: false, error: '驗證碼無效或已過期', code: 401 }

  const { getUserById, createSession: cs, clearFailedAttempts: cfa } = await import('./authStore')
  const user = await getUserById(userId)
  if (!user || !user.enabled) return { ok: false, error: '帳號不存在或已停用', code: 401 }

  await cfa(user.username)
  const session = await cs(user, 'totp')
  await writeAuditLog({ userId: user.id, username: user.username, action: 'auth.totp', result: 'ok' })
  return { ok: true, session }
}

// ── Active Directory ──────────────────────────────────────────
async function adLogin(username: string, password: string, cfg: AdAuthConfig): Promise<LoginResponse> {
  if (await isLockedOut(username))
    return { ok: false, error: '帳號已鎖定，請稍後再試', code: 423 }

  const user = await getUserByUsername(username)
  if (!user || !user.enabled) {
    await recordFailedAttempt(username)
    return { ok: false, error: 'AD 帳號不存在或未同步', code: 401 }
  }

  const adMethod = user.authMethods.find(m => m.type === 'ad' && m.enabled)
  if (!adMethod) return { ok: false, error: '此帳號未啟用 Active Directory 登入', code: 403 }

  if (!await verifyPassword(user.id, password)) {
    const { locked } = await recordFailedAttempt(username)
    if (locked) return { ok: false, error: 'AD 驗證失敗次數過多', code: 423 }
    return { ok: false, error: 'AD 帳號或密碼錯誤', code: 401 }
  }

  await clearFailedAttempts(username)
  const session = await createSession(user, 'ad')
  await writeAuditLog({ userId: user.id, username, action: 'auth.login', result: 'ok', details: { method: 'ad' } })
  return { ok: true, session }
}

// ── GitLab OAuth ──────────────────────────────────────────────
export function buildGitLabAuthUrl(cfg: GitLabAuthConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: cfg.clientId, redirect_uri: cfg.callbackUrl,
    response_type: 'code', scope: 'read_user openid', state,
  })
  return `${cfg.instanceUrl}/oauth/authorize?${params}`
}

async function gitlabCallbackLogin(code: string, state: string, cfg: GitLabAuthConfig): Promise<LoginResponse> {
  try {
    const tokenRes = await fetch(`${cfg.instanceUrl}/oauth/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: cfg.clientId, client_secret: cfg.clientSecret,
        code, grant_type: 'authorization_code', redirect_uri: cfg.callbackUrl }),
    })
    if (!tokenRes.ok) return { ok: false, error: 'GitLab token 交換失敗', code: 401 }
    const tokenData = await tokenRes.json() as { access_token?: string }
    if (!tokenData.access_token) return { ok: false, error: 'GitLab 未返回 access token', code: 401 }

    const userRes = await fetch(`${cfg.instanceUrl}/api/v4/user`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    })
    if (!userRes.ok) return { ok: false, error: 'GitLab 使用者資訊獲取失敗', code: 401 }
    const glUser = await userRes.json() as { id: number; username: string; name: string; email: string }

    if (cfg.allowedGroups.length > 0) {
      const groupsRes = await fetch(`${cfg.instanceUrl}/api/v4/groups?min_access_level=10`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      })
      const groups = groupsRes.ok
        ? (await groupsRes.json() as Array<{ full_path: string }>).map(g => g.full_path) : []
      if (!cfg.allowedGroups.some(g => groups.includes(g)))
        return { ok: false, error: '您不屬於允許登入的 GitLab 群組', code: 403 }
    }

    let user = await getUserByExternalId('gitlab', String(glUser.id))
    if (!user) {
      const { createUser, getUserById, setUserAuthMethod } = await import('./authStore')
      const safeU = await createUser({
        username: glUser.username, displayName: glUser.name,
        email: glUser.email, role: cfg.defaultRole,
        password: crypto.randomUUID(),
      })
      const rawUser = await getUserById(safeU.id)
      if (!rawUser) return { ok: false, error: '帳號建立失敗', code: 500 }
      user = rawUser
      await setUserAuthMethod(user.id, 'gitlab', true, { externalId: String(glUser.id), externalEmail: glUser.email })
      const { getUserById: gub2 } = await import('./authStore')
      user = (await gub2(user.id))!
    }

    if (!user.enabled) return { ok: false, error: '帳號已停用', code: 403 }
    const session = await createSession(user, 'gitlab')
    await writeAuditLog({ userId: user.id, username: user.username, action: 'auth.login', result: 'ok', details: { method: 'gitlab' } })
    return { ok: true, session }
  } catch (e) {
    console.error('[gitlabCallbackLogin]', e)
    return { ok: false, error: 'GitLab OAuth 流程發生錯誤', code: 500 }
  }
}

// ── Main dispatcher ───────────────────────────────────────────
export async function handleLogin(req: LoginRequest): Promise<LoginResponse> {
  const enabled = await getEnabledAuthMethods()

  if (req.method === 'local') {
    if (!enabled.find(m => m.type === 'local')) return { ok: false, error: '帳密登入功能已停用', code: 403 }
    return localLogin(req.username, req.password, req.totpCode)
  }
  if (req.method === 'ad') {
    const adCfg = enabled.find(m => m.type === 'ad') as AdAuthConfig | undefined
    if (!adCfg) return { ok: false, error: 'Active Directory 登入功能未啟用', code: 403 }
    return adLogin(req.username, req.password, adCfg)
  }
  if (req.method === 'gitlab') {
    const glCfg = enabled.find(m => m.type === 'gitlab') as GitLabAuthConfig | undefined
    if (!glCfg) return { ok: false, error: 'GitLab 登入功能未啟用', code: 403 }
    return gitlabCallbackLogin(req.gitlabCode ?? req.code ?? '', req.state ?? '', glCfg)
  }
  return { ok: false, error: '不支援的登入方式', code: 400 }
}

export async function handleTotpChallenge(challengeToken: string, code: string): Promise<LoginResponse> {
  return totpChallengeLogin(challengeToken, code)
}

export async function getGitLabRedirectUrl(state: string): Promise<string | null> {
  const enabled = await getEnabledAuthMethods()
  const cfg = enabled.find(m => m.type === 'gitlab') as GitLabAuthConfig | undefined
  if (!cfg) return null
  return buildGitLabAuthUrl(cfg, state)
}
