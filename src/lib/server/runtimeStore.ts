// ============================================================
// NEXTOPS v2 – Runtime Config Store (DB-backed)
// Persists runtime overrides in the app_settings table.
// Replaces the in-memory module-level variables.
// ============================================================
import { getDb } from './db/index.js'

// ── Internal helpers ──────────────────────────────────────────
async function getSetting(key: string): Promise<string | null> {
  const db = await getDb()
  const rows = await db.query<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?', [key]
  )
  return rows[0]?.value ?? null
}

async function setSetting(key: string, value: string): Promise<void> {
  const db = await getDb()
  const ts = new Date().toISOString()
  await db.exec(
    `INSERT INTO app_settings (key,value,updated_at) VALUES (?,?,?)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
    [key, value, ts]
  )
}

// ── Dify API key ──────────────────────────────────────────────

export async function getRuntimeDifyKey(): Promise<string> {
  return (await getSetting('dify_api_key')) ?? ''
}

export async function setRuntimeDifyKey(key: string): Promise<void> {
  const trimmed = key.trim()
  await setSetting('dify_api_key', trimmed)
  console.log(`[runtimeStore] difyApiKey ${trimmed ? 'SET (' + trimmed.slice(0, 6) + '…)' : 'CLEARED'}`)
}

// ── Proxy config ──────────────────────────────────────────────
export interface ProxyConfig {
  enabled:    boolean
  httpsProxy: string
  httpProxy:  string
  noProxy:    string
}

export async function getProxyConfig(): Promise<ProxyConfig> {
  const db = await getDb()
  const rows = await db.query<{ key: string; value: string }>(
    `SELECT key,value FROM app_settings WHERE key IN ('proxy_enabled','proxy_https','proxy_http','proxy_no_proxy')`
  )
  const map: Record<string, string> = {}
  for (const r of rows) map[r.key] = r.value
  return {
    enabled:    map['proxy_enabled']  === 'true',
    httpsProxy: map['proxy_https']    ?? '',
    httpProxy:  map['proxy_http']     ?? '',
    noProxy:    map['proxy_no_proxy'] ?? 'localhost,127.0.0.1',
  }
}

export async function setProxyConfig(cfg: Partial<ProxyConfig>): Promise<void> {
  const current = await getProxyConfig()
  const merged: ProxyConfig = {
    enabled:    cfg.enabled    ?? current.enabled,
    httpsProxy: cfg.httpsProxy ?? current.httpsProxy,
    httpProxy:  cfg.httpProxy  ?? current.httpProxy,
    noProxy:    cfg.noProxy    ?? current.noProxy,
  }
  await setSetting('proxy_enabled',  String(merged.enabled))
  await setSetting('proxy_https',    merged.httpsProxy)
  await setSetting('proxy_http',     merged.httpProxy)
  await setSetting('proxy_no_proxy', merged.noProxy)
  console.log(`[runtimeStore] proxy ${merged.enabled ? 'ENABLED httpsProxy=' + merged.httpsProxy : 'DISABLED'}`)
}

export async function resetProxyConfig(): Promise<void> {
  await setProxyConfig({ enabled: false, httpsProxy: '', httpProxy: '', noProxy: 'localhost,127.0.0.1' })
  console.log('[runtimeStore] proxy config RESET to defaults')
}
