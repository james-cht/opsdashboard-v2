// ============================================================
// NEXTOPS – Auth Adapter
// Clean Architecture: Infrastructure layer
// Handles all login strategy execution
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
} from './authStore'

// ── Local + optional TOTP login ─────────────────────────────
async function localLogin(
  username: string,
  password: string,
  totpCode?: string,
): Promise<LoginResponse> {
  if (isLockedOut(username)) {
    return { ok: false, error: '帳號已鎖定，請 15 分鐘後再試', code: 423 }
  }

  const user = getUserByUsername(username)
  if (!user || !user.enabled) {
    recordFailedAttempt(username)
    return { ok: false, error: '帳號或密碼錯誤', code: 401 }
  }

  const localMethod = user.authMethods.find(m => m.type === 'local' && m.enabled)
  if (!localMethod) {
    return { ok: false, error: '此帳號未啟用帳密登入', code: 403 }
  }

  if (!verifyPassword(user.id, password)) {
    const { locked, remaining } = recordFailedAttempt(username)
    if (locked) return { ok: false, error: '密碼錯誤次數過多，帳號已暫時鎖定', code: 423 }
    return { ok: false, error: `帳號或密碼錯誤（剩餘 ${remaining} 次）`, code: 401 }
  }

  // Check if TOTP is required for this user
  const totpMethod = user.authMethods.find(m => m.type === 'totp' && m.enabled && m.totpVerified)
  const settings   = getAuthSettings()
  const mfaRequired = totpMethod || settings.requireMfaForRoles.includes(user.role)

  if (mfaRequired) {
    if (!totpCode) {
      // Issue a challenge token for step-2
      const challengeToken = createTotpChallenge(user.id)
      return { ok: true, requireTotp: true, challengeToken }
    }
    // Validate inline TOTP code (single-step submission)
    const challenged = validateTotpChallenge(
      createTotpChallenge(user.id), // won't match — handled below
      totpCode,
    )
    // Direct TOTP check on user secret
    const { verifyTotp } = await import('./authStore')
    if (!totpMethod?.totpSecret || !(verifyTotp as unknown as (s:string,c:string)=>boolean)(totpMethod.totpSecret, totpCode)) {
      recordFailedAttempt(username)
      return { ok: false, error: '雙因素驗證碼錯誤', code: 401 }
    }
  }

  clearFailedAttempts(username)
  const session = createSession(user, 'local')
  return { ok: true, session }
}

// ── TOTP step-2 (challenge token + code) ────────────────────
async function totpChallengeLogin(
  challengeToken: string,
  code: string,
): Promise<LoginResponse> {
  const { validateTotpChallenge: validate, getUserById, createSession: cs } = await import('./authStore')
  const userId = validate(challengeToken, code)
  if (!userId) {
    return { ok: false, error: '驗證碼無效或已過期', code: 401 }
  }
  const user = getUserById(userId)
  if (!user || !user.enabled) {
    return { ok: false, error: '帳號不存在或已停用', code: 401 }
  }
  clearFailedAttempts(user.username)
  const session = cs(user, 'totp')
  return { ok: true, session }
}

// ── Active Directory (LDAP bind simulation) ──────────────────
// In production: use a real LDAP library via fetch to an LDAP-to-REST proxy,
// or call Active Directory via MSFT Graph API.
// Here we simulate a successful bind for configured users.
async function adLogin(
  username: string,
  password: string,
  cfg: AdAuthConfig,
): Promise<LoginResponse> {
  if (isLockedOut(username)) {
    return { ok: false, error: '帳號已鎖定，請稍後再試', code: 423 }
  }

  // Demo: accept if the user exists locally with AD method enabled
  const user = getUserByUsername(username)
  if (!user || !user.enabled) {
    // In real AD flow we'd attempt a bind here and create the user on first login
    recordFailedAttempt(username)
    return { ok: false, error: 'AD 帳號不存在或未同步', code: 401 }
  }

  const adMethod = user.authMethods.find(m => m.type === 'ad' && m.enabled)
  if (!adMethod) {
    return { ok: false, error: '此帳號未啟用 Active Directory 登入', code: 403 }
  }

  // Simulate LDAP bind: verify password against local store (demo)
  // Real impl: POST to LDAP proxy with bindDn template
  if (!verifyPassword(user.id, password)) {
    const { locked } = recordFailedAttempt(username)
    if (locked) return { ok: false, error: 'AD 驗證失敗次數過多', code: 423 }
    return { ok: false, error: 'AD 帳號或密碼錯誤', code: 401 }
  }

  clearFailedAttempts(username)
  const session = createSession(user, 'ad')
  return { ok: true, session }
}

// ── GitLab OAuth 2.0 ─────────────────────────────────────────
// Step 1: redirect URL builder (called by GET /auth/gitlab)
export function buildGitLabAuthUrl(cfg: GitLabAuthConfig, state: string): string {
  const params = new URLSearchParams({
    client_id:     cfg.clientId,
    redirect_uri:  cfg.callbackUrl,
    response_type: 'code',
    scope:         'read_user openid',
    state,
  })
  return `${cfg.instanceUrl}/oauth/authorize?${params}`
}

// Step 2: exchange code → access token → user info
async function gitlabCallbackLogin(
  code: string,
  state: string,
  cfg: GitLabAuthConfig,
): Promise<LoginResponse> {
  try {
    // Exchange code for access token
    const tokenRes = await fetch(`${cfg.instanceUrl}/oauth/token`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id:     cfg.clientId,
        client_secret: cfg.clientSecret,
        code,
        grant_type:    'authorization_code',
        redirect_uri:  cfg.callbackUrl,
      }),
    })
    if (!tokenRes.ok) return { ok: false, error: 'GitLab token 交換失敗', code: 401 }
    const tokenData = await tokenRes.json() as { access_token?: string }
    if (!tokenData.access_token) return { ok: false, error: 'GitLab 未返回 access token', code: 401 }

    // Fetch user info
    const userRes = await fetch(`${cfg.instanceUrl}/api/v4/user`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    })
    if (!userRes.ok) return { ok: false, error: 'GitLab 使用者資訊獲取失敗', code: 401 }
    const glUser = await userRes.json() as {
      id: number; username: string; name: string; email: string
    }

    // Check allowed groups (if configured)
    if (cfg.allowedGroups.length > 0) {
      const groupsRes = await fetch(`${cfg.instanceUrl}/api/v4/groups?min_access_level=10`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      })
      const groups = groupsRes.ok
        ? (await groupsRes.json() as Array<{ full_path: string }>).map(g => g.full_path)
        : []
      const allowed = cfg.allowedGroups.some(g => groups.includes(g))
      if (!allowed) return { ok: false, error: '您不屬於允許登入的 GitLab 群組', code: 403 }
    }

    // Find or create local user record
    let user = getUserByExternalId('gitlab', String(glUser.id))
    if (!user) {
      const { createUser } = await import('./authStore')
      const safeU = createUser({
        username:    glUser.username,
        displayName: glUser.name,
        email:       glUser.email,
        role:        cfg.defaultRole,
        password:    crypto.randomUUID(),  // random unusable password
      })
      const { getUserById } = await import('./authStore')
      const rawUser = getUserById(safeU.id)
      if (!rawUser) return { ok: false, error: '帳號建立失敗', code: 500 }
      user = rawUser
      // Attach gitlab method
      const { setUserAuthMethod } = await import('./authStore')
      setUserAuthMethod(user.id, 'gitlab', true, {
        externalId:    String(glUser.id),
        externalEmail: glUser.email,
      })
      // Re-fetch after mutation
      const { getUserById: gub2 } = await import('./authStore')
      user = gub2(user.id)!
    }

    if (!user.enabled) return { ok: false, error: '帳號已停用', code: 403 }

    const session = createSession(user, 'gitlab')
    return { ok: true, session }
  } catch (e) {
    console.error('[gitlabCallbackLogin]', e)
    return { ok: false, error: 'GitLab OAuth 流程發生錯誤', code: 500 }
  }
}

// ── Main dispatcher ──────────────────────────────────────────
export async function handleLogin(req: LoginRequest): Promise<LoginResponse> {
  const enabled = getEnabledAuthMethods()

  if (req.method === 'local') {
    if (!enabled.find(m => m.type === 'local')) {
      return { ok: false, error: '帳密登入功能已停用', code: 403 }
    }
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
    return gitlabCallbackLogin(req.code, req.state, glCfg)
  }

  return { ok: false, error: '不支援的登入方式', code: 400 }
}

// ── TOTP challenge step-2 ────────────────────────────────────
export async function handleTotpChallenge(
  challengeToken: string,
  code: string,
): Promise<LoginResponse> {
  return totpChallengeLogin(challengeToken, code)
}

// ── GitLab redirect URL helper ────────────────────────────────
export function getGitLabRedirectUrl(state: string): string | null {
  const enabled = getEnabledAuthMethods()
  const cfg = enabled.find(m => m.type === 'gitlab') as GitLabAuthConfig | undefined
  if (!cfg) return null
  return buildGitLabAuthUrl(cfg, state)
}
