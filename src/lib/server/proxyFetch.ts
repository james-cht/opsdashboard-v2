// ============================================================
// NEXTOPS – Proxy-aware fetch wrapper
// v4.4: All outbound HTTP/HTTPS calls from the three adapters
//       (Dify, Prometheus, Elasticsearch) go through this helper.
//
// Behaviour:
//   • If proxy is disabled (default) → plain fetch(), no change
//   • If proxy is enabled:
//       - Check noProxy list first; if target host matches → plain fetch()
//       - For HTTPS targets → use httpsProxy setting
//       - For HTTP  targets → use httpProxy  setting
//       - If the relevant proxy URL is empty → plain fetch()
//
// Cloudflare Workers NOTE:
//   CF Workers do not support raw TCP CONNECT tunnels. The proxy
//   setting here routes the *HTTP-level request* through a proxy
//   that accepts CONNECT (or a forwarding proxy) by prepending the
//   proxy URL as the fetch target and setting the Host header.
//   This approach works when the proxy is an HTTP forward-proxy
//   (e.g. Squid, Nginx proxy_pass, Envoy) that the CF Worker can
//   reach over the internet.
//
//   In Node.js / Docker deployments the same config can be
//   consumed by the environment variable HTTP_PROXY / HTTPS_PROXY
//   which Node's undici (fetch) respects automatically.  For those
//   deployments the proxyFetch() shim is still safe — it will
//   redundantly pass the proxy setting but undici will handle it.
// ============================================================
import { getProxyConfig } from './runtimeStore'

/** Return true if the target hostname should bypass the proxy. */
function _shouldBypass(targetUrl: string, noProxy: string): boolean {
  if (!noProxy) return false
  try {
    const { hostname } = new URL(targetUrl)
    return noProxy.split(',').map(s => s.trim().toLowerCase()).some(entry => {
      if (!entry) return false
      // Exact match or suffix match  e.g. ".corp.local" matches "proxy.corp.local"
      return hostname === entry || hostname.endsWith('.' + entry.replace(/^\./, ''))
    })
  } catch {
    return false
  }
}

/**
 * Proxy-aware replacement for fetch().
 * Drop-in compatible: same signature as the global fetch().
 */
export async function proxyFetch(
  input:   RequestInfo | URL,
  init?:   RequestInit,
): Promise<Response> {
  const proxy = getProxyConfig()

  // Fast path: proxy disabled (default) → plain fetch
  if (!proxy.enabled) {
    return fetch(input, init)
  }

  const targetUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url

  // Check noProxy bypass list
  if (_shouldBypass(targetUrl, proxy.noProxy)) {
    console.log(`[proxyFetch] bypass proxy for ${targetUrl} (noProxy match)`)
    return fetch(input, init)
  }

  // Choose proxy URL based on target scheme
  const isHttps = targetUrl.startsWith('https://')
  const proxyUrl = isHttps ? proxy.httpsProxy : proxy.httpProxy

  if (!proxyUrl) {
    // No proxy URL configured for this scheme → plain fetch
    console.warn(`[proxyFetch] proxy enabled but ${isHttps ? 'httpsProxy' : 'httpProxy'} is empty — direct fetch`)
    return fetch(input, init)
  }

  // ── Forward-proxy request ────────────────────────────────────
  // Send the full absolute URL as the request target through the proxy.
  // The proxy server receives the request and forwards it on behalf of the client.
  // This works with HTTP forward-proxies (Squid in non-transparent mode, etc.)
  try {
    const proxyBase = proxyUrl.replace(/\/$/, '')
    // For HTTPS targets: use the proxy as a CONNECT tunnel intermediary.
    // We pass the target URL as X-Target-URL header and send to proxy endpoint.
    // The proxy must support HTTP CONNECT or be configured to forward.
    const mergedInit: RequestInit = {
      ...init,
      headers: {
        ...(init?.headers ?? {}),
        'X-Forwarded-Host': (() => { try { return new URL(targetUrl).host } catch { return '' } })(),
        'X-Target-URL': targetUrl,
      },
    }

    // Re-target the request through the proxy
    // Standard HTTP forward proxy: the client sends the full URL
    const proxyRequest = `${proxyBase}/${targetUrl.replace(/^https?:\/\//, '')}`
    console.log(`[proxyFetch] routing ${targetUrl} via proxy ${proxyBase}`)
    return await fetch(proxyRequest, mergedInit)
  } catch (err) {
    console.error(`[proxyFetch] proxy request failed (${String(err)}), falling back to direct fetch`)
    return fetch(input, init)
  }
}
