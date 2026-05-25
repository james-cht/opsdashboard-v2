// ============================================================
// NEXTOPS – Dify Workflow API Adapter v3
// API spec (from curl reference):
//   POST /v1/workflows/run
//   Authorization: Bearer {api_key}
//   Content-Type: application/json
//   {
//     "inputs": { ...vars },   ← empty {} or { "query": "..." }
//     "response_mode": "streaming",
//     "user": "abc-123"
//   }
//
// v4.4 changes:
//   • Endpoint fixed: always POST to {difyBaseUrl}/v1/workflows/run
//     (removed erroneous /{difyWorkflowId} path segment)
//   • inputs: {} — passes the full prompt as inputs.query field;
//     if the Dify workflow has no "query" variable it still accepts {}
//   • proxyFetch() used when proxy is configured (see proxyStore.ts)
// ============================================================
import type { AppConfig } from './config'
import type { ChatMessage } from '$lib/types'
import { getAiChatResponse as getMockAI } from './mockData'
import { proxyFetch } from './proxyFetch'

// ── Dify SSE event shapes ─────────────────────────────────────
interface DifyTextChunk        { event: 'text_chunk';        data: { text: string } }
interface DifyWorkflowFinished { event: 'workflow_finished'; data: { outputs?: Record<string, unknown>; status: string } }
interface DifyNodeFinished     { event: 'node_finished';     data: { outputs?: Record<string, unknown> } }
interface DifyError            { event: 'error';             message: string; code: string }
type DifyEvent = DifyTextChunk | DifyWorkflowFinished | DifyNodeFinished | DifyError
  | { event: string }

// ── Alert context passed from the API route ───────────────────
export interface AlertContext {
  clusterId:        string
  clusterName:      string
  alertname:        string        // e.g. "KubeMemoryOvercommit"
  alertSummary:     string        // one-line summary
  alertDescription: string        // detailed description
  severity:         string        // warning / critical / info
  namespace?:       string
  pod?:             string
  node?:            string
}

// ── Build the structured diagnostic prompt ────────────────────
// Format matches the spec:
//   分析集群 [{cluster_id}] 內存異常報告：
//   【告警名稱】: ...
//   【告警摘要】: ...
//   【告警描述】: ...
//   任務：分析原因，給出繁體中文診斷建議。限 100 字。
// The prompt is passed as inputs.query so the Dify workflow LLM node receives it.
export function buildDiagnosticPrompt(ctx: AlertContext): string {
  const lines: string[] = [
    `分析集群 [${ctx.clusterId}] ${_alertTypeLabel(ctx.alertname)}異常報告：`,
    `【告警名稱】: ${ctx.alertname}`,
    `【告警摘要】: ${ctx.alertSummary}`,
    `【告警描述】: ${ctx.alertDescription}`,
    `【嚴重程度】: ${ctx.severity}`,
  ]
  if (ctx.namespace) lines.push(`【命名空間】: ${ctx.namespace}`)
  if (ctx.pod)       lines.push(`【Pod 名稱】: ${ctx.pod}`)
  if (ctx.node)      lines.push(`【節點名稱】: ${ctx.node}`)
  lines.push(`任務：分析原因，給出繁體中文診斷建議。限 100 字。`)
  return lines.join('\n')
}

function _alertTypeLabel(alertname: string): string {
  const lower = alertname.toLowerCase()
  if (lower.includes('memory') || lower.includes('mem') || lower.includes('oom')) return '記憶體'
  if (lower.includes('cpu'))    return 'CPU'
  if (lower.includes('disk') || lower.includes('storage') || lower.includes('pvc')) return '磁碟'
  if (lower.includes('network') || lower.includes('net')) return '網路'
  if (lower.includes('pod') || lower.includes('crash') || lower.includes('restart')) return 'Pod'
  if (lower.includes('node'))   return '節點'
  if (lower.includes('latency') || lower.includes('timeout')) return '延遲'
  return ''
}

// ── Build free-form chat prompt (non-alert chat) ──────────────
export function buildChatPrompt(
  userMessage:  string,
  clusterId:    string | undefined,
  clusterName:  string | undefined,
  history:      ChatMessage[],
): string {
  const clusterCtx = clusterId
    ? `當前操作叢集：${clusterName ?? clusterId} (ID: ${clusterId})`
    : '尚未選定特定叢集'

  const historyLines = history.slice(-6).map(m =>
    `${m.role === 'user' ? '用戶' : 'AI'}：${m.content.slice(0, 300)}`
  ).join('\n')

  return [
    `你是 NEXTOPS OPSGPT，一個專業的 SRE AI 助手，負責協助運維工程師診斷 Kubernetes 與混合環境故障。`,
    `${clusterCtx}`,
    `你擅長：根因分析(RCA)、kubectl 指令生成、Prometheus 查詢優化、Elasticsearch 日誌分析、告警解讀。`,
    `請用繁體中文回答，技術術語保留英文。回答要具體、可執行。`,
    ``,
    historyLines ? `近期對話摘要：\n${historyLines}\n` : '',
    `用戶問題：${userMessage}`,
  ].join('\n')
}

// ── Parse SSE stream → accumulated text ──────────────────────
async function parseDifyStream(response: Response): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('No response body stream')

  const decoder = new TextDecoder()
  let fullText = ''
  let buffer   = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    // SSE events are separated by \n\n
    const parts = buffer.split('\n\n')
    buffer = parts.pop() ?? ''

    for (const part of parts) {
      for (const line of part.split('\n')) {
        if (!line.startsWith('data:')) continue
        const jsonStr = line.slice(5).trim()
        if (!jsonStr || jsonStr === '[DONE]') continue
        try {
          const evt = JSON.parse(jsonStr) as DifyEvent
          if (evt.event === 'text_chunk') {
            fullText += (evt as DifyTextChunk).data.text
          } else if (evt.event === 'workflow_finished') {
            // Some Dify setups emit final text in workflow_finished.outputs
            const outputs = (evt as DifyWorkflowFinished).data.outputs ?? {}
            // Try multiple common output field names
            const out = outputs['text'] ?? outputs['output'] ?? outputs['answer']
              ?? outputs['result'] ?? outputs['response'] ?? ''
            if (typeof out === 'string' && out && !fullText) fullText = out
          } else if (evt.event === 'node_finished') {
            // Some workflows surface text in node_finished outputs
            const outputs = (evt as DifyNodeFinished).data.outputs ?? {}
            const out = outputs['text'] ?? outputs['output'] ?? outputs['answer'] ?? ''
            if (typeof out === 'string' && out && !fullText) fullText = out
          } else if (evt.event === 'error') {
            const e = evt as DifyError
            throw new Error(`Dify error ${e.code}: ${e.message}`)
          }
        } catch (e) {
          if (e instanceof SyntaxError) continue  // malformed JSON chunk – skip
          throw e
        }
      }
    }
  }

  return fullText.trim()
}

// ── Core Dify call ─────────────────────────────────────────────
// Endpoint: POST {difyBaseUrl}/v1/workflows/run
// Body structure mirrors the curl reference exactly:
//   { "inputs": { "query": "<prompt>" }, "response_mode": "streaming", "user": "..." }
// The `inputs` object MUST match the variables defined in the Dify workflow.
// If the workflow has no input variables, pass inputs: {} (no query field).
async function callDify(
  cfg:    AppConfig,
  prompt: string,
): Promise<string> {
  // ✅ Correct endpoint: always /v1/workflows/run (no workflow ID in path)
  const endpoint = `${cfg.difyBaseUrl}/v1/workflows/run`

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 45_000)  // 45 s for streaming

  try {
    // ── Dify Workflow request payload ──────────────────────────
    // inputs.query = the full prompt string
    // This matches the standard Dify workflow variable name "query".
    // If the workflow uses a different variable name, update this field.
    const payload = {
      inputs: {
        query: prompt,   // ← maps to Dify workflow input variable "query"
      },
      response_mode: 'streaming',   // SSE streaming response
      user: cfg.difyUser,           // user identifier for Dify audit logs
    }

    console.log(`[Dify] POST ${endpoint} user=${cfg.difyUser} prompt_len=${prompt.length}`)

    const res = await proxyFetch(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${cfg.difyApiKey}`,
        'Content-Type':  'application/json',
        'Accept':        'text/event-stream',
      },
      body:   JSON.stringify(payload),
      signal: controller.signal,
    })

    if (!res.ok) {
      const errBody = await res.text().catch(() => '')
      console.error(`[Dify] HTTP ${res.status} from ${endpoint}: ${errBody.slice(0, 300)}`)
      throw new Error(`Dify HTTP ${res.status}: ${errBody.slice(0, 200)}`)
    }

    const contentType = res.headers.get('content-type') ?? ''
    console.log(`[Dify] response content-type: ${contentType}`)

    if (contentType.includes('text/event-stream')) {
      const text = await parseDifyStream(res)
      console.log(`[Dify] stream complete, text_len=${text.length}`)
      return text
    }

    // Blocking mode fallback (when response_mode: blocking is used)
    const json = await res.json() as {
      data?: { outputs?: Record<string, unknown> }
      outputs?: Record<string, unknown>
    }
    const outputs = json.data?.outputs ?? json.outputs ?? {}
    return String(
      outputs['text'] ?? outputs['output'] ?? outputs['answer']
        ?? outputs['result'] ?? outputs['response'] ?? ''
    )

  } finally {
    clearTimeout(timer)
  }
}

// ── Public: AI chat (free-form) ───────────────────────────────
export async function callDifyChat(
  cfg:          AppConfig,
  userMessage:  string,
  clusterId?:   string,
  clusterName?: string,
  history:      ChatMessage[] = [],
): Promise<{ content: string; dataSource: string }> {
  if (!cfg.difyApiKey) {
    console.warn('[Dify] No API key – using mock AI response')
    const mock = getMockAI(userMessage, clusterId)
    return { content: mock.message.content, dataSource: 'mock' }
  }
  try {
    const prompt = buildChatPrompt(userMessage, clusterId, clusterName, history)
    const text   = await callDify(cfg, prompt)
    if (!text) throw new Error('Empty Dify response — check workflow output variable names')
    return { content: text, dataSource: 'dify' }
  } catch (err) {
    console.warn('[Dify] chat fallback to mock:', String(err))
    const mock = getMockAI(userMessage, clusterId)
    return { content: mock.message.content, dataSource: 'mock' }
  }
}

// ── Public: diagnostic alert analysis ────────────────────────
export async function callDifyDiagnostic(
  cfg: AppConfig,
  ctx: AlertContext,
): Promise<{ content: string; dataSource: string }> {
  if (!cfg.difyApiKey) {
    console.warn('[Dify] No API key – using mock diagnostic response')
    const mock = getMockAI(`診斷 ${ctx.alertname}`, ctx.clusterId)
    return { content: mock.message.content, dataSource: 'mock' }
  }
  try {
    const prompt = buildDiagnosticPrompt(ctx)
    const text   = await callDify(cfg, prompt)
    if (!text) throw new Error('Empty Dify diagnostic response')
    return { content: text, dataSource: 'dify' }
  } catch (err) {
    console.warn('[Dify] diagnostic fallback to mock:', String(err))
    const mock = getMockAI(`診斷 ${ctx.alertname}`, ctx.clusterId)
    return { content: mock.message.content, dataSource: 'mock' }
  }
}
