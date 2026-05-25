// ============================================================
// NEXTOPS – Runtime Config Store
// In-memory overrides that survive across requests within the
// same Worker instance but reset on redeploy/restart.
// v4.3: difyApiKey runtime override
// v4.4: proxy config runtime override (https + http proxy)
// ============================================================

// ── Dify API key override ─────────────────────────────────────
let _difyApiKey = ''

export function getRuntimeDifyKey(): string { return _difyApiKey }
export function setRuntimeDifyKey(key: string): void {
  _difyApiKey = key.trim()
  console.log(`[runtimeStore] difyApiKey ${_difyApiKey ? 'SET (' + _difyApiKey.slice(0, 6) + '…)' : 'CLEARED'}`)
}

// ── Proxy config ──────────────────────────────────────────────
export interface ProxyConfig {
  enabled:   boolean   // master switch — default OFF
  httpsProxy: string   // e.g. "https://proxy.corp.local:8080"  (for HTTPS targets)
  httpProxy:  string   // e.g. "http://proxy.corp.local:8080"   (for HTTP targets)
  noProxy:    string   // comma-separated hostnames to bypass   e.g. "localhost,127.0.0.1"
}

const _defaultProxy: ProxyConfig = {
  enabled:    false,
  httpsProxy: '',
  httpProxy:  '',
  noProxy:    'localhost,127.0.0.1',
}

let _proxy: ProxyConfig = { ..._defaultProxy }

export function getProxyConfig(): ProxyConfig { return { ..._proxy } }

export function setProxyConfig(cfg: Partial<ProxyConfig>): void {
  _proxy = {
    ..._proxy,
    ...cfg,
    // Always keep defaults for noProxy if cleared
    noProxy: cfg.noProxy ?? _proxy.noProxy,
  }
  console.log(`[runtimeStore] proxy ${_proxy.enabled ? 'ENABLED httpsProxy=' + _proxy.httpsProxy : 'DISABLED'}`)
}

export function resetProxyConfig(): void {
  _proxy = { ..._defaultProxy }
  console.log('[runtimeStore] proxy config RESET to defaults')
}
