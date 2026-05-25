// ============================================================
// NEXTOPS v2 – Hono API Router (server-side, DB-backed)
// ============================================================
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { getPrometheusData, getPrometheusDrillDown } from './prometheusAdapter'
import { queryElasticsearch, queryLogAnomalyRate } from './esAdapter'
import { callDifyChat, callDifyDiagnostic, type AlertContext } from './difyAdapter'
import {
  getDashboardData, getDiagnosticReport, getLogStream,
  getAuditReport, getActiveAlerts, getScenarioList,
  setActiveScenario, CLUSTER_DEFS,
} from './mockData'
import { getDemoMode, setDemoMode } from './demoStore'
import {
  getRuntimeDifyKey, setRuntimeDifyKey,
  getProxyConfig, setProxyConfig, resetProxyConfig,
  type ProxyConfig,
} from './runtimeStore'
import { writeAuditLog } from './authStore'
import type { ApiResponse, ChatRequest } from '$lib/types'

// ── Response helpers ─────────────────────────────────────────
const ok = <T>(data: T, extra?: Record<string, unknown>): ApiResponse<T> => ({
  ok: true, data, timestamp: new Date().toISOString(), ...extra,
} as ApiResponse<T>)

const fail = (error: string, code = 500): ApiResponse<never> => ({
  ok: false, error, code, timestamp: new Date().toISOString(),
})

function buildServerConfig() {
  const env = (typeof process !== 'undefined' && process.env) ? process.env : {} as NodeJS.ProcessEnv
  return {
    prometheusUrl:     env.PROMETHEUS_URL || '',
    esUrl:             env.ELASTICSEARCH_URL || '',
    difyBaseUrl:       env.DIFY_BASE_URL || 'https://api.dify.ai/v1',
    difyApiKey:        env.DIFY_API_KEY || '',
    prometheusEnabled: !!env.PROMETHEUS_URL,
    esEnabled:         !!env.ELASTICSEARCH_URL,
    refreshIntervalMs: Number(env.REFRESH_INTERVAL_MS) || 30000,
  }
}

// ── Router ────────────────────────────────────────────────────
export const apiRouter = new Hono().basePath('/api/v1')

apiRouter.use('*', cors({ origin: '*', allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'] }))
apiRouter.use('*', logger())

// ── Health ────────────────────────────────────────────────────
apiRouter.get('/health', async (c) => {
  const cfg = buildServerConfig()
  const demoMode = await getDemoMode()
  const difyKey  = await getRuntimeDifyKey()
  return c.json({
    status: 'ok', version: '2.0.0',
    config: {
      prometheusUrl: cfg.prometheusUrl, esUrl: cfg.esUrl,
      difyBaseUrl: cfg.difyBaseUrl, difyApiKeySet: !!(difyKey || cfg.difyApiKey),
      prometheusEnabled: cfg.prometheusEnabled, esEnabled: cfg.esEnabled,
      aiEnabled: !!(difyKey || cfg.difyApiKey), demoMode,
      db: process.env.DATABASE_URL ? 'postgresql' : 'sqlite',
    },
  })
})

// ── Runtime AI Key ────────────────────────────────────────────
apiRouter.get('/ai/key', async (c) => c.json(ok({ runtimeKeySet: !!(await getRuntimeDifyKey()) })))

apiRouter.put('/ai/key', async (c) => {
  let body: { key?: string }
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  const key = typeof body.key === 'string' ? body.key.trim() : ''
  await setRuntimeDifyKey(key)
  return c.json(ok({ runtimeKeySet: !!(await getRuntimeDifyKey()) }))
})

// ── Demo Mode ─────────────────────────────────────────────────
apiRouter.get('/demo', async (c) => c.json(ok({ demoMode: await getDemoMode() })))
apiRouter.post('/demo', async (c) => {
  let body: { enabled?: boolean }
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  if (typeof body.enabled !== 'boolean') return c.json(fail('enabled (boolean) required', 400), 400)
  await setDemoMode(body.enabled)
  await writeAuditLog({ action: 'demo.toggle', details: { enabled: body.enabled } })
  return c.json(ok({ demoMode: await getDemoMode() }))
})

// ── Dashboard ─────────────────────────────────────────────────
apiRouter.get('/dashboard', async (c) => {
  const cfg = buildServerConfig()
  const timeRange = c.req.query('timeRange') ?? '1h'
  const demo = await getDemoMode()
  if (demo) return c.json(ok({ ...getDashboardData(), dataSource: 'mock', timeRange }))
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
  const demo = await getDemoMode()
  if (demo) return c.json(ok(getDashboardData().clusters))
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
  const id  = c.req.param('id')
  const cfg = buildServerConfig()
  const demo = await getDemoMode()
  try {
    const data = (!demo && cfg.prometheusEnabled) ? await getPrometheusData(cfg) : getDashboardData()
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
  const cfg       = buildServerConfig()
  const demo      = await getDemoMode()
  const difyKey   = await getRuntimeDifyKey()
  try {
    const base = getDiagnosticReport(clusterId)
    if (!demo && cfg.prometheusEnabled) {
      try {
        const { drillDown, ioProcesses } = await getPrometheusDrillDown(cfg, clusterId)
        Object.assign(base, { drillDown, ioProcesses })
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        (base as Record<string, unknown>).dataError = { source: 'prometheus', message: msg }
      }
    }
    const alerts         = getActiveAlerts(clusterId)
    const primaryAlert   = alerts[0]
    const effectiveCfg   = { ...cfg, difyApiKey: difyKey || cfg.difyApiKey }
    const aiEnabled      = !!(effectiveCfg.difyApiKey)
    if (!demo && aiEnabled && primaryAlert) {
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
  const page      = Number(c.req.query('page')     ?? 0)
  const pageSize  = Number(c.req.query('pageSize') ?? 50)
  const level     = c.req.query('level')    ?? ''
  const cluster   = c.req.query('cluster')  ?? ''
  const timeRange = c.req.query('timeRange') ?? '1h'
  const cfg  = buildServerConfig()
  const demo = await getDemoMode()
  if (demo) return c.json(ok({ ...getLogStream(page, pageSize, level || undefined, cluster || undefined), dataSource: 'mock', timeRange }))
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

// ── Audit log (DB) ────────────────────────────────────────────
apiRouter.get('/audit-log', async (c) => {
  const limit  = Number(c.req.query('limit')  ?? 200)
  const offset = Number(c.req.query('offset') ?? 0)
  const { getAuditLog } = await import('./authStore.js')
  const entries = await getAuditLog(limit, offset)
  return c.json(ok(entries))
})

// ── AI Chat ───────────────────────────────────────────────────
apiRouter.post('/ai/chat', async (c) => {
  let body: ChatRequest
  try { body = await c.req.json<ChatRequest>() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  if (!body.message?.trim()) return c.json(fail('message required', 400), 400)
  const cfg      = buildServerConfig()
  const demo     = await getDemoMode()
  const difyKey  = await getRuntimeDifyKey()
  const effectiveCfg = { ...cfg, difyApiKey: difyKey || cfg.difyApiKey }
  const aiEnabled    = !!effectiveCfg.difyApiKey
  if (demo || !aiEnabled) {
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
  await writeAuditLog({ action: 'scenario.activate', details: { id } })
  return c.json(ok({ activated: id, dashboard: getDashboardData(), scenarios: getScenarioList() }))
})

// ── Proxy Config ──────────────────────────────────────────────
apiRouter.get('/proxy', async (c) => {
  const p = await getProxyConfig()
  return c.json(ok({ enabled: p.enabled, httpsProxy: p.httpsProxy, httpProxy: p.httpProxy, noProxy: p.noProxy }))
})
apiRouter.put('/proxy', async (c) => {
  let body: Partial<ProxyConfig>
  try { body = await c.req.json() } catch { return c.json(fail('Invalid JSON', 400), 400) }
  await setProxyConfig({
    enabled:    typeof body.enabled    === 'boolean' ? body.enabled    : undefined,
    httpsProxy: typeof body.httpsProxy === 'string'  ? body.httpsProxy : undefined,
    httpProxy:  typeof body.httpProxy  === 'string'  ? body.httpProxy  : undefined,
    noProxy:    typeof body.noProxy    === 'string'  ? body.noProxy    : undefined,
  })
  await writeAuditLog({ action: 'proxy.update', details: body })
  return c.json(ok(await getProxyConfig()))
})
apiRouter.delete('/proxy', async (c) => {
  await resetProxyConfig()
  return c.json(ok(await getProxyConfig()))
})

// ── Config ────────────────────────────────────────────────────
apiRouter.get('/config', async (c) => {
  const cfg   = buildServerConfig()
  const proxy = await getProxyConfig()
  const difyKey = await getRuntimeDifyKey()
  const demo  = await getDemoMode()
  return c.json({
    prometheusUrl: cfg.prometheusUrl, esUrl: cfg.esUrl,
    difyBaseUrl: cfg.difyBaseUrl,
    difyApiKeySet: !!(difyKey || cfg.difyApiKey),
    runtimeDifyKeySet: !!difyKey,
    prometheusEnabled: cfg.prometheusEnabled, esEnabled: cfg.esEnabled,
    aiEnabled: !!(difyKey || cfg.difyApiKey),
    refreshIntervalMs: cfg.refreshIntervalMs,
    demoMode: demo, proxyEnabled: proxy.enabled,
    proxyHttps: proxy.httpsProxy, proxyHttp: proxy.httpProxy, proxyNoProxy: proxy.noProxy,
    db: process.env.DATABASE_URL ? 'postgresql' : 'sqlite',
  })
})

// ── 404 ───────────────────────────────────────────────────────
apiRouter.all('*', (c) => c.json(fail('Not found', 404), 404))
