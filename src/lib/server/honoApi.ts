// ============================================================
// NEXTOPS v2 – Hono API Router (server-side)
// Adapted from the original api.ts for SvelteKit server routes
// ============================================================
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { getPrometheusData, getPrometheusDrillDown } from './prometheusAdapter'
import { queryElasticsearch, queryLogAnomalyRate } from './esAdapter'
import { callDifyChat, callDifyDiagnostic, type AlertContext } from './difyAdapter'
import {
  getDashboardData,
  getDiagnosticReport,
  getLogStream,
  getAuditReport,
  getActiveAlerts,
  getScenarioList,
  setActiveScenario,
  CLUSTER_DEFS,
} from './mockData'
import { getDemoMode, setDemoMode } from './demoStore'
import {
  getRuntimeDifyKey, setRuntimeDifyKey,
  getProxyConfig, setProxyConfig, resetProxyConfig,
  type ProxyConfig,
} from './runtimeStore'
import type { ApiResponse, ChatRequest } from '$lib/types'

// ── Response helpers ─────────────────────────────────────────
const ok = <T>(data: T, extra?: Record<string, unknown>): ApiResponse<T> => ({
  ok: true, data, timestamp: new Date().toISOString(), ...extra,
} as ApiResponse<T>)

const fail = (error: string, code = 500): ApiResponse<never> => ({
  ok: false, error, code, timestamp: new Date().toISOString(),
})

// ── Mock config (no env bindings in SvelteKit server functions) ──
// Uses process.env / platform env in production
function buildServerConfig() {
  const env = (typeof process !== 'undefined' && process.env) ? process.env : {}
  return {
    prometheusUrl:     env.PROMETHEUS_URL || '',
    esUrl:             env.ELASTICSEARCH_URL || '',
    difyBaseUrl:       env.DIFY_BASE_URL || 'https://api.dify.ai/v1',
    difyApiKey:        env.DIFY_API_KEY || '',
    prometheusEnabled: !!env.PROMETHEUS_URL,
    esEnabled:         !!env.ELASTICSEARCH_URL,
    aiEnabled:         !!(env.DIFY_API_KEY || getRuntimeDifyKey()),
    refreshIntervalMs: Number(env.REFRESH_INTERVAL_MS) || 30000,
  }
}

// ── Router ────────────────────────────────────────────────────
export const apiRouter = new Hono().basePath('/api/v1')

apiRouter.use('*', cors({ origin: '*', allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'] }))
apiRouter.use('*', logger())

// ── Health ────────────────────────────────────────────────────
apiRouter.get('/health', (c) => {
  const cfg = buildServerConfig()
  return c.json({
    status: 'ok', version: '2.0.0',
    config: {
      prometheusUrl: cfg.prometheusUrl, esUrl: cfg.esUrl,
      difyBaseUrl: cfg.difyBaseUrl, difyApiKeySet: !!cfg.difyApiKey,
      prometheusEnabled: cfg.prometheusEnabled, esEnabled: cfg.esEnabled,
      aiEnabled: cfg.aiEnabled, demoMode: getDemoMode(),
    },
  })
})

// ── Runtime AI Key ────────────────────────────────────────────
apiRouter.get('/ai/key', (c) => c.json(ok({ runtimeKeySet: !!getRuntimeDifyKey() })))

apiRouter.put('/ai/key', async (c) => {
  let body: { key?: string }
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  const key = typeof body.key === 'string' ? body.key.trim() : ''
  setRuntimeDifyKey(key)
  return c.json(ok({ runtimeKeySet: !!getRuntimeDifyKey() }))
})

// ── Demo Mode ─────────────────────────────────────────────────
apiRouter.get('/demo', (c) => c.json(ok({ demoMode: getDemoMode() })))
apiRouter.post('/demo', async (c) => {
  let body: { enabled?: boolean }
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  if (typeof body.enabled !== 'boolean') return c.json(fail('enabled (boolean) required', 400), 400)
  setDemoMode(body.enabled)
  return c.json(ok({ demoMode: getDemoMode() }))
})

// ── Dashboard ─────────────────────────────────────────────────
apiRouter.get('/dashboard', async (c) => {
  const cfg = buildServerConfig()
  const timeRange = (c.req.query('timeRange') ?? '1h') as string
  if (getDemoMode()) return c.json(ok({ ...getDashboardData(), dataSource: 'mock', timeRange }))
  try {
    if (cfg.prometheusEnabled) {
      const [promData, logAnomaly] = await Promise.all([
        getPrometheusData(cfg, timeRange),
        cfg.esEnabled ? queryLogAnomalyRate(cfg, timeRange) : null,
      ])
      if (logAnomaly !== null) (promData.summary as Record<string, unknown>).logAnomaly = logAnomaly
      return c.json(ok({ ...promData, timeRange }))
    }
    return c.json(ok({ ...getDashboardData(), dataSource: 'mock', timeRange }))
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return c.json(ok({ ...getDashboardData(), dataSource: 'mock', dataError: { source: 'prometheus', message: msg }, timeRange }))
  }
})

// ── Clusters ──────────────────────────────────────────────────
apiRouter.get('/clusters', async (c) => {
  if (getDemoMode()) return c.json(ok(getDashboardData().clusters))
  const cfg = buildServerConfig()
  try {
    if (cfg.prometheusEnabled) {
      const data = await getPrometheusData(cfg)
      return c.json(ok(data.clusters))
    }
    return c.json(ok(getDashboardData().clusters))
  } catch { return c.json(ok(getDashboardData().clusters)) }
})

apiRouter.get('/clusters/:id', async (c) => {
  const id = c.req.param('id')
  const cfg = buildServerConfig()
  try {
    const data = (!getDemoMode() && cfg.prometheusEnabled) ? await getPrometheusData(cfg) : getDashboardData()
    const cluster = data.clusters.find(cl => cl.id === id)
    if (!cluster) return c.json(fail('Cluster not found', 404), 404)
    return c.json(ok(cluster))
  } catch {
    const cluster = CLUSTER_DEFS.find(c2 => c2.id === id)
    if (!cluster) return c.json(fail('Cluster not found', 404), 404)
    return c.json(ok(cluster))
  }
})

// ── Diagnostics ───────────────────────────────────────────────
apiRouter.get('/diagnostics/:clusterId', async (c) => {
  const clusterId = c.req.param('clusterId')
  const cfg = buildServerConfig()
  try {
    const base = getDiagnosticReport(clusterId)
    if (!getDemoMode() && cfg.prometheusEnabled) {
      try {
        const { drillDown, ioProcesses } = await getPrometheusDrillDown(cfg, clusterId)
        Object.assign(base, { drillDown, ioProcesses })
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        (base as Record<string, unknown>).dataError = { source: 'prometheus', message: msg }
      }
    }
    const alerts = getActiveAlerts(clusterId)
    const primaryAlert = alerts[0]
    const effectiveCfg = { ...cfg, difyApiKey: getRuntimeDifyKey() || cfg.difyApiKey }
    if (!getDemoMode() && effectiveCfg.aiEnabled && effectiveCfg.difyApiKey && primaryAlert) {
      const alertCtx: AlertContext = {
        clusterId, clusterName: base.envName,
        alertname: primaryAlert.alertname, alertSummary: primaryAlert.summary,
        alertDescription: primaryAlert.description, severity: primaryAlert.severity,
        namespace: primaryAlert.namespace, pod: primaryAlert.pod, node: primaryAlert.node,
      }
      const { content, dataSource } = await callDifyDiagnostic(effectiveCfg, alertCtx)
      base.rca = { ...base.rca, correlation: content }
      return c.json(ok({ ...base, dataSource }))
    }
    return c.json(ok({ ...base, dataSource: 'mock' }))
  } catch (e) {
    console.error('[diagnostics]', e)
    return c.json(ok({ ...getDiagnosticReport(clusterId), dataSource: 'mock' }))
  }
})

// ── Alerts ────────────────────────────────────────────────────
apiRouter.get('/alerts', (c) => {
  const clusterId = c.req.query('clusterId')
  return c.json(ok(getActiveAlerts(clusterId ?? undefined)))
})

apiRouter.post('/alerts/webhook', async (c) => {
  try {
    const body = await c.req.json()
    console.log('[alert-webhook]', JSON.stringify(body).slice(0, 500))
    return c.json({ received: true, alerts: body.alerts?.length ?? 0 })
  } catch { return c.json(fail('Invalid webhook payload', 400), 400) }
})

// ── Logs ──────────────────────────────────────────────────────
apiRouter.get('/logs', async (c) => {
  const page     = Number(c.req.query('page')     ?? 0)
  const pageSize = Number(c.req.query('pageSize') ?? 50)
  const level    = c.req.query('level')    ?? ''
  const cluster  = c.req.query('cluster')  ?? ''
  const timeRange = (c.req.query('timeRange') ?? '1h') as string
  const cfg = buildServerConfig()
  if (getDemoMode()) return c.json(ok({ ...getLogStream(page, pageSize, level || undefined, cluster || undefined), dataSource: 'mock', timeRange }))
  try {
    if (cfg.esEnabled) {
      const result = await queryElasticsearch(cfg, page, pageSize, level || undefined, cluster || undefined, timeRange)
      return c.json(ok(result))
    }
    return c.json(ok({ ...getLogStream(page, pageSize, level || undefined, cluster || undefined), dataSource: 'mock', timeRange }))
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return c.json(ok({ ...getLogStream(page, pageSize), dataSource: 'mock', dataError: { source: 'elasticsearch', message: msg }, timeRange }))
  }
})

// ── Audit ─────────────────────────────────────────────────────
apiRouter.get('/audit/:clusterId', async (c) => {
  const clusterId = c.req.param('clusterId')
  try { return c.json(ok({ ...getAuditReport(clusterId), dataSource: 'mock' })) }
  catch { return c.json(fail('Audit fetch failed'), 500) }
})

// ── AI Chat ───────────────────────────────────────────────────
apiRouter.post('/ai/chat', async (c) => {
  let body: ChatRequest
  try { body = await c.req.json<ChatRequest>() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  if (!body.message?.trim()) return c.json(fail('message required', 400), 400)
  const cfg = buildServerConfig()
  const effectiveCfg = { ...cfg, difyApiKey: getRuntimeDifyKey() || cfg.difyApiKey }
  if (getDemoMode() || !effectiveCfg.aiEnabled) {
    const { getAiChatResponse } = await import('./mockData')
    const mock = getAiChatResponse(body.message, body.clusterId)
    return c.json(ok({ ...mock, dataSource: 'mock' }))
  }
  const clusterName = CLUSTER_DEFS.find(cl => cl.id === body.clusterId)?.name
  const { content, dataSource } = await callDifyChat(
    effectiveCfg, body.message, body.clusterId, clusterName, body.history ?? []
  )
  return c.json(ok({
    message: { id: `msg-${Date.now()}`, role: 'assistant', content, timestamp: new Date().toISOString() },
    suggestedActions: ['查看完整根因報告', '執行自動修復', '通知 On-Call 工程師'],
    dataSource,
  }))
})

// ── Scenarios ─────────────────────────────────────────────────
apiRouter.get('/scenarios', (c) => c.json(ok(getScenarioList())))
apiRouter.post('/scenarios/activate', async (c) => {
  let body: { id?: string }
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  const id = body.id?.trim()
  if (!id) return c.json(fail('id required', 400), 400)
  const success = setActiveScenario(id)
  if (!success) return c.json(fail(`Unknown scenario: ${id}`, 404), 404)
  const dashboard = getDashboardData()
  return c.json(ok({ activated: id, dashboard, scenarios: getScenarioList() }))
})

// ── Proxy Config ──────────────────────────────────────────────
apiRouter.get('/proxy', (c) => {
  const p = getProxyConfig()
  return c.json(ok({ enabled: p.enabled, httpsProxy: p.httpsProxy, httpProxy: p.httpProxy, noProxy: p.noProxy }))
})
apiRouter.put('/proxy', async (c) => {
  let body: Partial<ProxyConfig>
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  setProxyConfig({
    enabled:    typeof body.enabled    === 'boolean' ? body.enabled    : undefined,
    httpsProxy: typeof body.httpsProxy === 'string'  ? body.httpsProxy : undefined,
    httpProxy:  typeof body.httpProxy  === 'string'  ? body.httpProxy  : undefined,
    noProxy:    typeof body.noProxy    === 'string'  ? body.noProxy    : undefined,
  })
  return c.json(ok(getProxyConfig()))
})
apiRouter.delete('/proxy', (c) => { resetProxyConfig(); return c.json(ok(getProxyConfig())) })

// ── Config ────────────────────────────────────────────────────
apiRouter.get('/config', (c) => {
  const cfg = buildServerConfig()
  const proxy = getProxyConfig()
  return c.json({
    prometheusUrl: cfg.prometheusUrl, esUrl: cfg.esUrl,
    difyBaseUrl: cfg.difyBaseUrl,
    difyApiKeySet: !!(getRuntimeDifyKey() || cfg.difyApiKey),
    runtimeDifyKeySet: !!getRuntimeDifyKey(),
    prometheusEnabled: cfg.prometheusEnabled, esEnabled: cfg.esEnabled,
    aiEnabled: cfg.aiEnabled, refreshIntervalMs: cfg.refreshIntervalMs,
    demoMode: getDemoMode(), proxyEnabled: proxy.enabled,
    proxyHttps: proxy.httpsProxy, proxyHttp: proxy.httpProxy, proxyNoProxy: proxy.noProxy,
  })
})

// ── 404 ───────────────────────────────────────────────────────
apiRouter.all('*', (c) => c.json(fail('Not found', 404), 404))
