// ============================================================
// NEXTOPS – Mock Data Provider v2
// Extensible demo scenario system:
//   - 5 built-in scenario presets (normal / oom / disk / network / cascade)
//   - Each scenario has its own clusters, logs, diagnostics, audit data
//   - New scenarios can be added by pushing to SCENARIO_REGISTRY
//   - Active scenario is selected via NEXTOPS_SCENARIO env var or
//     the /api/v1/scenarios/activate endpoint at runtime
// ============================================================
import type {
  DashboardData, DiagnosticReport, LogStreamResponse,
  AuditReport, ChatResponse, Cluster, LogEntry, AuditMetric,
} from '$lib/types'

// ─── Tiny helpers ────────────────────────────────────────────
const rand = (min: number, max: number) =>
  Math.floor(Math.random() * (max - min + 1)) + min
const now = () => new Date().toISOString()
const ago = (seconds: number) =>
  new Date(Date.now() - seconds * 1000).toISOString()
const pct = (n: number) => `${n}%`

// ─── Shared region definitions ────────────────────────────────
export const REGIONS = ['longhua', 'yantai', 'chongqing', 'vietnam', 'na', 'cttv'] as const

// ============================================================
// SCENARIO DEFINITION TYPES
// ============================================================
export interface ScenarioClusterOverride {
  id:      string
  cpu?:    string
  mem?:    string
  disk?:   string
  alerts?: number
  status?: Cluster['status']
  nodes?:  string
}

export interface ScenarioAlert {
  clusterId:   string
  alertname:   string
  summary:     string
  description: string
  severity:    'critical' | 'warning' | 'info'
  namespace?:  string
  pod?:        string
  node?:       string
}

export interface ScenarioLogEntry {
  level:   LogEntry['level']
  service: string
  cluster: string
  message: string
  anomalyScore?: number
}

export interface ScenarioDefinition {
  id:          string
  label:       string              // Chinese label shown in UI
  description: string
  icon:        string              // FontAwesome class e.g. "fa-fire"
  color:       string              // accent colour for UI badge
  // Overrides applied on top of baseline cluster data
  clusterOverrides: ScenarioClusterOverride[]
  // Active alerts for this scenario
  alerts: ScenarioAlert[]
  // Extra log lines injected at the top of the log stream
  logs: ScenarioLogEntry[]
  // Summary KPI overrides (null = use default random)
  summary?: {
    logAnomaly?:       number
    pipelineSuccess?:  number
    timeoutPipelines?: number
  }
  // Diagnostic report overrides per cluster
  diagnostics?: Record<string, {
    title:       string
    severity:    DiagnosticReport['severity']
    rca:         DiagnosticReport['rca']
    recommendations: string[]
    ioProcesses: DiagnosticReport['ioProcesses']
  }>
  // Audit score overrides per cluster
  auditOverrides?: Record<string, {
    score:   number
    metrics: AuditMetric[]
  }>
}

// ============================================================
// BASELINE CLUSTER DATA  (used by all scenarios as base)
// ============================================================
const BASELINE_CLUSTERS: Cluster[] = [
  {
    id: 'lh-prod', name: '龍華-生產', region: 'longhua', type: '混合環境',
    k8s:  { cpu: pct(rand(38,52)), mem: pct(62), disk: pct(30) },
    node: { cpu: pct(12), mem: pct(15), disk: pct(22) },
    nodes: '42/42', alerts: 0, status: 'normal',
  },
  {
    id: 'yt-prod', name: '煙台-生產', region: 'yantai', type: '混合環境',
    k8s:  { cpu: pct(rand(40,55)), mem: pct(58), disk: pct(35) },
    node: { cpu: pct(10), mem: pct(12), disk: pct(15) },
    nodes: '40/40', alerts: 0, status: 'normal',
  },
  {
    id: 'cq-prod', name: '重慶-生產', region: 'chongqing', type: '混合環境',
    k8s:  { cpu: pct(rand(28,40)), mem: pct(45), disk: pct(28) },
    node: { cpu: pct(5), mem: pct(8), disk: pct(10) },
    nodes: '12/12', alerts: 0, status: 'normal',
  },
  {
    id: 'vn-prod', name: '越南-生產', region: 'vietnam', type: '混合環境',
    k8s:  { cpu: pct(rand(42,58)), mem: pct(55), disk: pct(42) },
    node: { cpu: pct(8), mem: pct(10), disk: pct(12) },
    nodes: '24/24', alerts: 0, status: 'normal',
  },
  {
    id: 'na-prod', name: 'NA-生產', region: 'na', type: '混合環境',
    k8s:  { cpu: pct(rand(50,65)), mem: pct(60), disk: pct(45) },
    node: { cpu: pct(18), mem: pct(22), disk: pct(28) },
    nodes: '15/15', alerts: 0, status: 'normal',
  },
  {
    id: 'cttv-prod', name: 'CTTV-生產', region: 'cttv', type: '混合環境',
    k8s:  { cpu: pct(rand(12,25)), mem: pct(30), disk: pct(18) },
    node: { cpu: pct(2), mem: pct(5), disk: pct(8) },
    nodes: '8/8', alerts: 0, status: 'normal',
  },
]

// ── Lookup helper ──────────────────────────────────────────────
export const CLUSTER_DEFS = BASELINE_CLUSTERS

export const getClusterName = (id: string) =>
  CLUSTER_DEFS.find(c => c.id === id)?.name ?? id

// ============================================================
// ① SCENARIO: NORMAL (all-green baseline demo)
// ============================================================
const SCENARIO_NORMAL: ScenarioDefinition = {
  id: 'normal', label: '正常運行', icon: 'fa-check-circle', color: '#34d399',
  description: '所有叢集正常運行，資源利用率在健康閾值內，無活動告警。適合展示系統正常狀態。',
  clusterOverrides: [],
  alerts: [],
  summary: { logAnomaly: 12, pipelineSuccess: 99, timeoutPipelines: 2 },
  logs: [
    { level: 'INFO',  service: 'kube-apiserver',    cluster: '龍華-生產', message: '[apiserver] Serving 8443/tcp — 1,204 active connections' },
    { level: 'INFO',  service: 'prometheus',         cluster: '煙台-生產', message: '[prometheus] Scrape cycle complete: 342 targets, 0 failures' },
    { level: 'DEBUG', service: 'fluentd-forwarder',  cluster: '重慶-生產', message: '[fluentd] Buffer flush OK: 12,340 records → Elasticsearch' },
    { level: 'INFO',  service: 'cert-manager',       cluster: '越南-生產', message: '[cert-manager] Certificate renewed: wildcard.vn.efoxconn.com (90d)' },
    { level: 'INFO',  service: 'nginx-ingress',      cluster: 'NA-生產',   message: '[nginx] Health check passed: upstream=order-api, latency=8ms' },
  ],
}

// ============================================================
// ② SCENARIO: OOM — Memory overcommit crisis (煙台 + NA)
// ============================================================
const SCENARIO_OOM: ScenarioDefinition = {
  id: 'oom', label: 'OOM 記憶體危機', icon: 'fa-memory', color: '#f87171',
  description: '煙台與NA叢集發生記憶體過度分配，多個 Pod 被 OOMKill，CI 流水線中斷，訂單服務延遲飆升。',
  clusterOverrides: [
    { id: 'yt-prod', cpu: '88%', mem: '97%', disk: '72%', alerts: 3, status: 'critical', nodes: '38/40' },
    { id: 'na-prod', cpu: '75%', mem: '91%', disk: '55%', alerts: 2, status: 'warning',  nodes: '14/15' },
  ],
  alerts: [
    {
      clusterId: 'yt-prod', alertname: 'KubeMemoryOvercommit',
      summary: '煙台叢集記憶體超分配 97%，OOMKiller 已啟動',
      description: 'Namespace production 中 order-api-7d9f Pod 記憶體請求總量超過節點可用量。Node-04 剩餘可分配記憶體僅 214MiB，觸發 OOMKill，Pod 已重啟 6 次。',
      severity: 'critical', namespace: 'production', pod: 'order-api-7d9f-xk8p2', node: 'node-04',
    },
    {
      clusterId: 'yt-prod', alertname: 'KubePodCrashLooping',
      summary: 'order-api Pod CrashLoopBackOff (重啟 6 次)',
      description: 'Pod order-api-7d9f-xk8p2 在過去 15 分鐘內重啟 6 次。Exit code 137 (OOMKill)。容器記憶體限制 2Gi，實際峰值 2.3Gi。',
      severity: 'critical', namespace: 'production', pod: 'order-api-7d9f-xk8p2',
    },
    {
      clusterId: 'na-prod', alertname: 'KubeNodeMemoryPressure',
      summary: 'NA node-03 記憶體壓力告警',
      description: 'node-03 MemoryPressure 條件為 True。可用記憶體 420MiB / 16Gi。kubelet 已驅逐低優先級 Pod。',
      severity: 'warning', node: 'node-03',
    },
  ],
  summary: { logAnomaly: 78, pipelineSuccess: 61, timeoutPipelines: 34 },
  logs: [
    { level: 'CRITICAL', service: 'order-api',        cluster: '煙台-生產', message: '[order-api] OOMKill: container exceeded 2Gi memory limit (RSS=2.31Gi)', anomalyScore: 0.98 },
    { level: 'CRITICAL', service: 'kubelet',           cluster: '煙台-生產', message: '[kubelet] Evicted pod production/order-api-7d9f-xk8p2 due to memory pressure', anomalyScore: 0.97 },
    { level: 'ERROR',    service: 'order-api',         cluster: '煙台-生產', message: '[order-api] CrashLoopBackOff: restart #6, backoff=5m0s', anomalyScore: 0.95 },
    { level: 'ERROR',    service: 'ci-pipeline',       cluster: '煙台-生產', message: '[ci-runner] Job #1204 aborted: build node OOM, exit code 137', anomalyScore: 0.92 },
    { level: 'WARN',     service: 'kubelet',           cluster: 'NA-生產',   message: '[kubelet] node-03 MemoryPressure=True, evicting BestEffort pods', anomalyScore: 0.81 },
    { level: 'ERROR',    service: 'payment-svc',       cluster: '煙台-生產', message: '[payment-svc] DB pool exhausted: 50/50 connections in use, queuing requests', anomalyScore: 0.88 },
    { level: 'WARN',     service: 'prometheus',        cluster: '煙台-生產', message: '[prometheus] Alert FIRING: KubeMemoryOvercommit for 18m', anomalyScore: 0.72 },
    { level: 'ERROR',    service: 'nginx-ingress',     cluster: '煙台-生產', message: '[nginx] 502 Bad Gateway: upstream order-api unavailable (3 retries)', anomalyScore: 0.89 },
    { level: 'WARN',     service: 'hpa-controller',    cluster: '煙台-生產', message: '[hpa] Cannot scale order-api: insufficient cluster memory', anomalyScore: 0.71 },
    { level: 'INFO',     service: 'alertmanager',      cluster: '煙台-生產', message: '[alertmanager] Notification sent: PagerDuty #INC-4421 opened' },
  ],
  diagnostics: {
    'yt-prod': {
      title: '煙台叢集記憶體過度分配 OOMKill 根因分析報告',
      severity: 'critical',
      rca: {
        probingResult: '深度探測：Node-04 在 18:32 起記憶體可用量急劇下降，18:47 觸發 OOMKill。根因追蹤至 order-api Deployment 在 v2.4.1 版本引入的連接池洩漏 Bug — 每請求洩漏 ~2KB，在流量高峰（QPS 1,200）下累積至 2.3Gi 超出 Limit。',
        correlation: 'AI 關聯分析（置信度 97%）：記憶體增長曲線與 order-api v2.4.1 部署時間高度吻合（Pearson r=0.94）。同時段 Elasticsearch 日誌中 order-api 的 GC overhead 警告頻率上升 340%，進一步確認記憶體洩漏假設。',
        confidenceScore: 97,
      },
      recommendations: [
        '立即回滾 order-api 至 v2.4.0：kubectl rollout undo deployment/order-api -n production',
        '驅逐高壓節點：kubectl drain node-04 --ignore-daemonsets --delete-emptydir-data',
        '緊急擴展節點池：在 NA 區域增加 2 個 m5.4xlarge 節點以緊急承接流量',
        '修復 v2.4.1 連接池洩漏後，設置 LimitRange memory.limit=2Gi + requests=1.5Gi',
        '配置 HPA memory-based 自動擴縮：targetAverageUtilization=70',
      ],
      ioProcesses: [
        { name: 'order-api-7d9f',     value: '2.31',  unit: 'Gi/mem', highlight: true },
        { name: 'ci-runner-1204',     value: '1.82',  unit: 'Gi/mem' },
        { name: 'postgres-main',      value: '1.20',  unit: 'Gi/mem' },
        { name: 'redis-cache',        value: '0.85',  unit: 'Gi/mem' },
        { name: 'fluentd-forwarder',  value: '0.42',  unit: 'Gi/mem' },
      ],
    },
  },
}

// ============================================================
// ③ SCENARIO: DISK — Storage saturation (龍華 disk I/O storm)
// ============================================================
const SCENARIO_DISK: ScenarioDefinition = {
  id: 'disk', label: '磁碟 I/O 風暴', icon: 'fa-hdd', color: '#fbbf24',
  description: '龍華生產叢集本地存儲吞吐量飽和。大型 CI 編譯任務佔用磁碟 I/O 總線，導致後端訂單接口響應延遲突增。',
  clusterOverrides: [
    { id: 'lh-prod', cpu: '62%', mem: '72%', disk: '91%', alerts: 2, status: 'warning', nodes: '41/42' },
    { id: 'cq-prod', cpu: '38%', mem: '48%', disk: '55%', alerts: 1, status: 'warning', nodes: '12/12' },
  ],
  alerts: [
    {
      clusterId: 'lh-prod', alertname: 'KubeNodeDiskPressure',
      summary: '龍華 Node-02/Node-04 磁碟壓力告警',
      description: 'node-02 根分區使用率 91%（閾值 85%），DiskPressure 條件已 True 持續 23 分鐘。/var/lib/docker overlay2 佔用 280Gi，其中 CI 臨時層 212Gi。',
      severity: 'warning', namespace: 'ci-cd', pod: 'ci-compiler-882', node: 'node-02',
    },
    {
      clusterId: 'lh-prod', alertname: 'HighDiskIOWait',
      summary: '磁碟 IO-Wait 持續高於 45%，影響後端服務延遲',
      description: 'node-02 iowait% 穩定在 45-68% 超過 18 分鐘。關聯分析顯示 ci-compiler-882 的大型編譯任務（3.2Gi 臨時輸出）是主要元兇。',
      severity: 'warning', namespace: 'ci-cd',
    },
  ],
  summary: { logAnomaly: 61, pipelineSuccess: 78, timeoutPipelines: 22 },
  logs: [
    { level: 'CRITICAL', service: 'kubelet',        cluster: '龍華-生產', message: '[kubelet] DiskPressure=True on node-02: rootfs 91% used (threshold 85%)', anomalyScore: 0.96 },
    { level: 'ERROR',    service: 'ci-compiler',    cluster: '龍華-生產', message: '[ci-compiler-882] Temp write failed: no space left on device (/var/lib/docker)', anomalyScore: 0.94 },
    { level: 'WARN',     service: 'payment-svc',    cluster: '龍華-生產', message: '[payment-svc] p99 latency spike: 1240ms (baseline 80ms) — DB write contention', anomalyScore: 0.82 },
    { level: 'ERROR',    service: 'postgres-main',  cluster: '龍華-生產', message: '[postgres] Checkpoint duration 420s exceeded limit 300s — I/O saturation', anomalyScore: 0.91 },
    { level: 'WARN',     service: 'nginx-ingress',  cluster: '龍華-生產', message: '[nginx] Upstream timeout: payment-svc response > 30s, circuit breaker open', anomalyScore: 0.78 },
    { level: 'ERROR',    service: 'logger-agent',   cluster: '龍華-生產', message: '[logger-agent] Write buffer overflow: disk write rate 142 MB/s, queue=full', anomalyScore: 0.88 },
    { level: 'WARN',     service: 'etcd',           cluster: '龍華-生產', message: '[etcd] Slow disk write: wal sync took 2.1s (warn threshold 1s)', anomalyScore: 0.74 },
    { level: 'WARN',     service: 'kube-scheduler', cluster: '重慶-生產', message: '[scheduler] Node node-04 unschedulable: DiskPressure taint applied', anomalyScore: 0.65 },
    { level: 'INFO',     service: 'alertmanager',   cluster: '龍華-生產', message: '[alertmanager] Alert KubeNodeDiskPressure firing for 23m → Slack #sre-alerts' },
    { level: 'DEBUG',    service: 'prometheus',     cluster: '龍華-生產', message: '[prometheus] TSDB compaction delayed: disk IO contention' },
  ],
  diagnostics: {
    'lh-prod': {
      title: '集群本地存儲吞吐量飽和 — 磁碟 I/O 風暴根因分析',
      severity: 'warning',
      rca: {
        probingResult: '深度探測：龍華 Node-02 在 14:20 起磁碟 I/O-Wait 穩定在 45% 以上。追蹤到 ci-compiler-882（Job #882）在 14:18 啟動，佔用 212Gi 臨時存儲（Docker overlay2），超出預期 10 倍。',
        correlation: 'AI 關聯（置信度 98%）：I/O-Wait 波峰與 ci-compiler-882 啟動時間相關性 98%（Pearson r=0.97）。postgres Checkpoint 延遲（420s vs 正常 30s）、payment-svc p99 延遲飆升（1240ms）均在 ci 任務啟動後 2 分鐘內出現，呈因果鏈。',
        confidenceScore: 98,
      },
      recommendations: [
        '立即終止 CI 任務：kubectl delete job ci-compiler-882 -n ci-cd',
        '驅逐高壓節點：kubectl drain node-02 --ignore-daemonsets --delete-emptydir-data',
        '強制 CI 任務調度至有 SSD 標籤的專用節點：nodeSelector: storage=nvme',
        '設置 LimitRange ephemeral-storage limit=20Gi，防止單任務佔用過多臨時空間',
        '升級 node-02 本地磁碟至 NVMe（StorageClass: nvme-fast），I/O 吞吐從 150MB/s → 3GB/s',
      ],
      ioProcesses: [
        { name: 'ci-compiler-882',   value: '142.5', unit: 'MB/s', highlight: true },
        { name: 'logger-agent-v4',   value: '98.2',  unit: 'MB/s' },
        { name: 'postgres-main',     value: '45.1',  unit: 'MB/s' },
        { name: 'fluentd-forwarder', value: '28.7',  unit: 'MB/s' },
        { name: 'prometheus-tsdb',   value: '11.3',  unit: 'MB/s' },
      ],
    },
  },
}

// ============================================================
// ④ SCENARIO: NETWORK — Cross-region packet loss (越南 + NA)
// ============================================================
const SCENARIO_NETWORK: ScenarioDefinition = {
  id: 'network', label: '跨區網路故障', icon: 'fa-network-wired', color: '#a78bfa',
  description: '越南與NA叢集間出現跨區域網路封包遺失（28%），影響服務網格通訊，gRPC 超時率飆升至 34%。',
  clusterOverrides: [
    { id: 'vn-prod', cpu: '68%', mem: '62%', disk: '45%', alerts: 3, status: 'critical', nodes: '23/24' },
    { id: 'na-prod', cpu: '55%', mem: '58%', disk: '42%', alerts: 2, status: 'warning',  nodes: '15/15' },
  ],
  alerts: [
    {
      clusterId: 'vn-prod', alertname: 'NetworkPacketLoss',
      summary: '越南→NA 跨區封包遺失率 28%（閾值 5%）',
      description: '越南 AZ → NA AZ 的 BGP 路由異常，AS65000 路由撤銷導致流量繞行增加 3 跳，RTT 從 45ms 升至 380ms，封包遺失率 28.4%。影響 payment-svc 的跨區 gRPC 調用。',
      severity: 'critical', namespace: 'production',
    },
    {
      clusterId: 'vn-prod', alertname: 'ServiceMeshHighErrorRate',
      summary: 'Istio sidecar gRPC 超時率 34%',
      description: 'Istio mTLS 握手超時（readTimeout=5s）。payment-svc → fraud-detection-svc 的跨叢集調用超時率從基準 0.1% 飆升至 34.2%，觸發熔斷器 OPEN 狀態。',
      severity: 'critical', namespace: 'production',
    },
    {
      clusterId: 'na-prod', alertname: 'HighGRPCErrorRate',
      summary: 'NA 側 gRPC 錯誤率 29%',
      description: 'fraud-detection-svc 收到的請求中，29% 因 context deadline exceeded 而回傳 DEADLINE_EXCEEDED。SLO 違反，30 分鐘滑窗錯誤預算消耗 82%。',
      severity: 'warning', namespace: 'production',
    },
  ],
  summary: { logAnomaly: 71, pipelineSuccess: 88, timeoutPipelines: 15 },
  logs: [
    { level: 'CRITICAL', service: 'istio-pilot',       cluster: '越南-生產', message: '[istio] Circuit breaker OPEN: payment-svc→fraud-detection, error_rate=34.2%', anomalyScore: 0.97 },
    { level: 'ERROR',    service: 'payment-svc',        cluster: '越南-生產', message: '[payment-svc] gRPC DEADLINE_EXCEEDED: fraud-detection-svc (timeout=5s, elapsed=5.002s)', anomalyScore: 0.95 },
    { level: 'ERROR',    service: 'fraud-detection',    cluster: 'NA-生產',   message: '[fraud-detection] Context cancelled: client disconnected before response', anomalyScore: 0.93 },
    { level: 'WARN',     service: 'envoy-proxy',        cluster: '越南-生產', message: '[envoy] Upstream reset: CONNECT_ERROR to 10.96.42.18:8080, retry 3/3', anomalyScore: 0.85 },
    { level: 'ERROR',    service: 'kube-proxy',         cluster: '越南-生產', message: '[kube-proxy] iptables rule sync failed: network interface eth1 unreachable', anomalyScore: 0.91 },
    { level: 'WARN',     service: 'coredns',            cluster: '越南-生產', message: '[coredns] DNS lookup timeout for fraud-detection-svc.na-prod: 3.2s', anomalyScore: 0.73 },
    { level: 'CRITICAL', service: 'bgp-router',         cluster: '越南-生產', message: '[bgp] Route AS65000 withdrawn: peer 203.0.113.1 session reset', anomalyScore: 0.99 },
    { level: 'ERROR',    service: 'order-api',          cluster: '越南-生產', message: '[order-api] Payment verification failed: circuit breaker open (fraud-detection)', anomalyScore: 0.88 },
    { level: 'WARN',     service: 'prometheus',         cluster: '越南-生產', message: '[prometheus] Remote-write to NA Thanos failed: connection refused (retry 4)', anomalyScore: 0.68 },
    { level: 'INFO',     service: 'alertmanager',       cluster: '越南-生產', message: '[alertmanager] PagerDuty #INC-4422 created: NetworkPacketLoss critical' },
  ],
  diagnostics: {
    'vn-prod': {
      title: '越南叢集跨區 BGP 路由異常 — 服務網格通訊中斷根因分析',
      severity: 'critical',
      rca: {
        probingResult: '深度探測：越南 AZ 的 BGP peer 203.0.113.1 在 10:14 發生 session reset，AS65000 前綴路由撤銷。流量繞行新增 3 跳（RTT +335ms），觸發 Istio 熔斷器及 gRPC 超時鏈式反應。',
        correlation: 'AI 關聯（置信度 95%）：BGP session reset 時間戳與 payment-svc gRPC 錯誤率飆升完全對齊（Δt<30s）。Envoy access log 顯示 CONNECT_ERROR 率在同一時間從 0.1% → 34.2%，確認是網路層問題而非應用層 Bug。',
        confidenceScore: 95,
      },
      recommendations: [
        '聯繫 ISP 恢復 BGP session：bgpctl show neighbor 203.0.113.1 → 確認對端狀態',
        '臨時切換流量路由至備用路徑：ip route add 0.0.0.0/0 via 203.0.114.1 metric 50',
        '調整 Istio 熔斷器超時值：connectionTimeout: 10s, retryOn: connect-failure,reset',
        '啟用 fraud-detection-svc 本地快取降級：fallback_mode=local_cache_only',
        '長期：實施多路徑 BGP（ECMP）及自動故障轉移（BFD 檢測時間 <1s）',
      ],
      ioProcesses: [
        { name: 'payment-svc (gRPC)',     value: '34.2', unit: '%err', highlight: true },
        { name: 'fraud-detection (gRPC)', value: '29.1', unit: '%err' },
        { name: 'envoy-proxy (drops)',    value: '28.4', unit: '%loss' },
        { name: 'coredns (timeout)',      value: '12.3', unit: '%fail' },
        { name: 'prometheus (rwrite)',    value: '8.1',  unit: '%fail' },
      ],
    },
  },
}

// ============================================================
// ⑤ SCENARIO: CASCADE — Multi-cluster cascade failure
// ============================================================
const SCENARIO_CASCADE: ScenarioDefinition = {
  id: 'cascade', label: '多叢集級聯故障', icon: 'fa-bomb', color: '#ef4444',
  description: '重慶 etcd 腦裂引發 API Server 選主失敗，控制平面不可用。同時觸發龍華和煙台的依賴服務連鎖崩潰，4 個叢集進入告警狀態。',
  clusterOverrides: [
    { id: 'cq-prod', cpu: '95%', mem: '92%', disk: '78%', alerts: 5, status: 'critical', nodes: '10/12' },
    { id: 'lh-prod', cpu: '87%', mem: '84%', disk: '68%', alerts: 3, status: 'critical', nodes: '40/42' },
    { id: 'yt-prod', cpu: '78%', mem: '75%', disk: '55%', alerts: 2, status: 'warning',  nodes: '38/40' },
    { id: 'vn-prod', cpu: '62%', mem: '58%', disk: '44%', alerts: 1, status: 'warning',  nodes: '24/24' },
  ],
  alerts: [
    {
      clusterId: 'cq-prod', alertname: 'EtcdNoLeader',
      summary: '重慶 etcd 叢集失去 Leader（腦裂）',
      description: 'etcd 3 節點中 2 節點因網路分區無法達成 quorum。Leader 選舉超時 >30s。Kubernetes API Server 進入唯讀模式，所有寫操作被拒絕（503）。',
      severity: 'critical', namespace: 'kube-system',
    },
    {
      clusterId: 'cq-prod', alertname: 'KubeAPIServerDown',
      summary: '重慶 kube-apiserver 進入唯讀模式',
      description: 'API Server 因 etcd 無 Leader 而拒絕寫請求。kubectl apply/delete/patch 全部返回 503 ServiceUnavailable。正在嘗試 Leader 重選。',
      severity: 'critical', namespace: 'kube-system',
    },
    {
      clusterId: 'lh-prod', alertname: 'KubePodNotReady',
      summary: '龍華 23 個 Pod 因重慶配置中心不可達而 NotReady',
      description: '龍華 production 命名空間中依賴重慶配置中心（config-server）的服務無法完成 readinessProbe。payment-svc, order-api, catalog-svc 等共 23 個 Pod 狀態為 0/1 NotReady。',
      severity: 'critical', namespace: 'production',
    },
    {
      clusterId: 'yt-prod', alertname: 'HighErrorRate5xx',
      summary: '煙台 API 閘道 5xx 錯誤率 41%',
      description: '由於上游重慶服務不可達，煙台 API 閘道返回 503/504 錯誤率飆升至 41%。影響前端用戶端，SLO 違反（目標 99.9%）。',
      severity: 'warning', namespace: 'production',
    },
  ],
  summary: { logAnomaly: 93, pipelineSuccess: 42, timeoutPipelines: 68 },
  logs: [
    { level: 'CRITICAL', service: 'etcd',             cluster: '重慶-生產', message: '[etcd] Lost leader election: cluster has no leader (quorum lost, 1/3 members)', anomalyScore: 0.99 },
    { level: 'CRITICAL', service: 'kube-apiserver',   cluster: '重慶-生產', message: '[apiserver] Entering read-only mode: etcd connection refused (503)', anomalyScore: 0.99 },
    { level: 'CRITICAL', service: 'kube-controller',  cluster: '重慶-生產', message: '[controller-manager] Leader election failed: context deadline exceeded', anomalyScore: 0.98 },
    { level: 'ERROR',    service: 'config-server',    cluster: '重慶-生產', message: '[config-server] Cannot write to etcd: etcdserver: no leader', anomalyScore: 0.97 },
    { level: 'CRITICAL', service: 'payment-svc',      cluster: '龍華-生產', message: '[payment-svc] Config fetch failed: config-server.cq-prod unreachable (timeout 30s)', anomalyScore: 0.96 },
    { level: 'ERROR',    service: 'order-api',         cluster: '龍華-生產', message: '[order-api] readinessProbe failed: GET /health → connection refused (cq config)', anomalyScore: 0.94 },
    { level: 'CRITICAL', service: 'api-gateway',      cluster: '煙台-生產', message: '[api-gw] Upstream pool empty: all payment-svc backends NotReady (0/8)', anomalyScore: 0.97 },
    { level: 'ERROR',    service: 'nginx-ingress',    cluster: '煙台-生產', message: '[nginx] 503 Service Unavailable: no upstream available for /api/payment/*', anomalyScore: 0.95 },
    { level: 'WARN',     service: 'coredns',          cluster: '重慶-生產', message: '[coredns] Cannot update DNS records: kube-apiserver read-only', anomalyScore: 0.78 },
    { level: 'ERROR',    service: 'prometheus',        cluster: '重慶-生產', message: '[prometheus] ServiceMonitor reconcile failed: API server 503', anomalyScore: 0.85 },
    { level: 'WARN',     service: 'catalog-svc',      cluster: '越南-生產', message: '[catalog-svc] Degraded mode: config-server circuit breaker open, using local cache', anomalyScore: 0.67 },
    { level: 'INFO',     service: 'alertmanager',     cluster: '重慶-生產', message: '[alertmanager] P0 incident opened: EtcdNoLeader + cascade → PagerDuty #INC-4423' },
  ],
  diagnostics: {
    'cq-prod': {
      title: '重慶 etcd 腦裂引發控制平面崩潰 — 多叢集級聯故障根因分析',
      severity: 'critical',
      rca: {
        probingResult: '深度探測：重慶 etcd node-02 在 09:42 因底層 NIC firmware Bug 導致網路短暫中斷 8s，觸發 etcd heartbeat 超時（electionTimeout=1000ms）。node-01 與 node-03 均認為對方失聯，同時發起選舉，形成腦裂（split-brain）。quorum 從 2/3 降至 1/3，Kubernetes API Server 進入唯讀保護模式。',
        correlation: 'AI 關聯（置信度 96%）：etcd 腦裂 → API Server 唯讀 → config-server 寫入失敗 → 龍華/煙台依賴服務無法拉取配置 → readinessProbe 失敗 → Pod NotReady → 閘道 5xx 飆升。整條級聯鏈在 4 分鐘內完成，根源單點為 etcd NIC firmware。',
        confidenceScore: 96,
      },
      recommendations: [
        '緊急恢復 etcd quorum：手動強制 leader：etcdctl member update <id> --peer-urls=<url>',
        '重啟 API Server Pod 以清除唯讀鎖：kubectl rollout restart deploy/kube-apiserver -n kube-system',
        '恢復 config-server 寫入能力後，逐步重啟龍華依賴服務（順序：config → payment → order → catalog）',
        '更新 etcd 節點 NIC firmware 至 v2.1.4（修復 heartbeat 超時 Bug）',
        '長期：etcd 擴展為 5 節點（容忍 2 節點故障），並配置 learner 節點無投票只同步',
      ],
      ioProcesses: [
        { name: 'etcd-member-01',    value: '0',    unit: 'quorum', highlight: true },
        { name: 'kube-apiserver',    value: '503',  unit: 'status' },
        { name: 'config-server',     value: '100',  unit: '%err' },
        { name: 'payment-svc (lh)',  value: '23',   unit: 'NotReady' },
        { name: 'api-gw (yt) 5xx',  value: '41.2', unit: '%err' },
      ],
    },
  },
}

// ============================================================
// SCENARIO REGISTRY — add new scenarios here
// ============================================================
export const SCENARIO_REGISTRY: ScenarioDefinition[] = [
  SCENARIO_NORMAL,
  SCENARIO_OOM,
  SCENARIO_DISK,
  SCENARIO_NETWORK,
  SCENARIO_CASCADE,
]

// Runtime active scenario state (server-side, reset on redeploy)
let _activeScenarioId = 'disk'  // default: disk is the most visually interesting

export function getActiveScenario(): ScenarioDefinition {
  return SCENARIO_REGISTRY.find(s => s.id === _activeScenarioId) ?? SCENARIO_DISK
}

export function setActiveScenario(id: string): boolean {
  const found = SCENARIO_REGISTRY.find(s => s.id === id)
  if (!found) return false
  _activeScenarioId = id
  return true
}

export function getScenarioList() {
  return SCENARIO_REGISTRY.map(s => ({
    id:          s.id,
    label:       s.label,
    icon:        s.icon,
    color:       s.color,
    description: s.description,
    active:      s.id === _activeScenarioId,
  }))
}

// ============================================================
// DATA BUILDERS  (apply scenario on top of baseline)
// ============================================================

/** Apply per-cluster overrides from the active scenario. */
function applyOverrides(base: Cluster[], overrides: ScenarioClusterOverride[]): Cluster[] {
  return base.map(c => {
    const o = overrides.find(x => x.id === c.id)
    if (!o) return c
    return {
      ...c,
      k8s:    { ...c.k8s, cpu: o.cpu ?? c.k8s.cpu, mem: o.mem ?? c.k8s.mem, disk: o.disk ?? c.k8s.disk },
      alerts: o.alerts  ?? c.alerts,
      status: o.status  ?? c.status,
      nodes:  o.nodes   ?? c.nodes,
    }
  })
}

export function getDashboardData(): DashboardData {
  const s = getActiveScenario()
  const clusters = applyOverrides(BASELINE_CLUSTERS, s.clusterOverrides)
  const summary = {
    logAnomaly:       s.summary?.logAnomaly       ?? rand(12, 40),
    pipelineSuccess:  s.summary?.pipelineSuccess  ?? rand(88, 99),
    timeoutPipelines: s.summary?.timeoutPipelines ?? rand(2, 12),
    alertTrend: (() => {
      const base = Array.from({ length: 12 }, (_, i) => rand(8, 30))
      // For non-normal scenarios, spike the last 3 bars
      if (s.id !== 'normal') {
        base[9]  = rand(45, 60)
        base[10] = rand(60, 85)
        base[11] = rand(70, 95)
      }
      return base
    })(),
  }
  return { summary, clusters, lastUpdated: now(), dataSource: 'mock' } as DashboardData & { dataSource: string }
}

export function getDiagnosticReport(clusterId: string): DiagnosticReport {
  const s = getActiveScenario()
  const cluster = applyOverrides(BASELINE_CLUSTERS, s.clusterOverrides)
    .find(c => c.id === clusterId)
  const override = s.diagnostics?.[clusterId]
  const envName  = cluster?.name ?? clusterId
  const isWarn   = (cluster?.status ?? 'normal') !== 'normal'

  if (override) {
    const drillLen = 24
    return {
      clusterId, envName,
      title:           override.title,
      severity:        override.severity,
      rca:             override.rca,
      recommendations: override.recommendations,
      ioProcesses:     override.ioProcesses,
      drillDown: Array.from({ length: drillLen }, (_, i) =>
        i > 18 ? rand(65, 95) : rand(8, 40)),
      generatedAt: now(),
    }
  }

  // Generic fallback for clusters without a specific override
  return {
    clusterId, envName,
    title: isWarn
      ? `${envName} 資源異常告警分析報告`
      : `${envName} 運行狀態健康評估報告`,
    severity: isWarn ? 'warning' : 'info',
    rca: {
      probingResult: isWarn
        ? `深度探測：${envName} 偵測到資源使用率異常，部分節點超過告警閾值。`
        : `深度探測：${envName} 所有節點運行正常，各項指標均在健康閾值以內。`,
      correlation: isWarn
        ? `AI 關聯分析（置信度 85%）：異常與近期部署變更及流量增長具有時間相關性。`
        : `AI 關聯分析：未偵測到異常模式，近 60 分鐘日誌錯誤率維持在 0.3% 以下。`,
      confidenceScore: isWarn ? 85 : 99,
    },
    recommendations: isWarn
      ? [
          '檢查近期部署是否引入資源消耗異常',
          '評估是否需要水平擴展（kubectl scale）',
          '設置 ResourceQuota 限制命名空間資源用量',
        ]
      : [
          '繼續保持當前資源配置，無需立即行動',
          '建議定期執行 etcd 碎片整理',
          '評估下季度容量規劃，確保餘量 ≥ 30%',
        ],
    drillDown: Array.from({ length: 24 }, (_, i) =>
      i > 18 && isWarn ? rand(55, 85) : rand(8, 35)),
    ioProcesses: isWarn
      ? [
          { name: 'unknown-high-io',   value: String(rand(80, 150)), unit: 'MB/s', highlight: true },
          { name: 'fluentd-forwarder', value: '28.7', unit: 'MB/s' },
          { name: 'prometheus-tsdb',   value: '11.3', unit: 'MB/s' },
        ]
      : [
          { name: 'prometheus-tsdb',  value: '8.2', unit: 'MB/s' },
          { name: 'fluentd-forwarder', value: '5.1', unit: 'MB/s' },
          { name: 'kube-apiserver',   value: '2.9', unit: 'MB/s' },
        ],
    generatedAt: now(),
  }
}

// ── Shared background log pool ────────────────────────────────
const BACKGROUND_LOGS: ScenarioLogEntry[] = [
  { level: 'INFO',  service: 'kube-scheduler',    cluster: '龍華-生產', message: '[scheduler] Pod nginx-7d4-xx2 assigned to node-07 (score=92)' },
  { level: 'DEBUG', service: 'kubelet',            cluster: '煙台-生產', message: '[kubelet] Volume mount successful: PVC data-postgres-0 → /var/lib/postgresql/data' },
  { level: 'INFO',  service: 'prometheus',         cluster: '重慶-生產', message: '[prometheus] Scrape: 342 targets OK, 0 failed, duration=1.2s' },
  { level: 'DEBUG', service: 'fluentd-forwarder',  cluster: '越南-生產', message: '[fluentd] Chunk flush: 8,240 records → ES in 340ms' },
  { level: 'INFO',  service: 'cert-manager',       cluster: 'NA-生產',   message: '[cert-manager] Certificate api.na.efoxconn.com renewed, valid 90d' },
  { level: 'INFO',  service: 'nginx-ingress',      cluster: 'CTTV-生產', message: '[nginx] Config reload OK: 42 upstreams, 0 errors' },
  { level: 'DEBUG', service: 'coredns',            cluster: '龍華-生產', message: '[coredns] Cache hit rate 98.4%, upstream query 1.2ms avg' },
  { level: 'INFO',  service: 'kube-apiserver',     cluster: '煙台-生產', message: '[apiserver] Audit: user sre-ops applied Deployment/order-api v2.4.2' },
  { level: 'WARN',  service: 'postgres-replica',   cluster: '重慶-生產', message: '[postgres] Replication lag 3.2s on replica-02 (warning threshold 2s)', anomalyScore: 0.45 },
  { level: 'INFO',  service: 'vault-agent',        cluster: '越南-生產', message: '[vault] Secret lease renewed: db/creds/order-api (TTL=1h)' },
  { level: 'DEBUG', service: 'istio-pilot',        cluster: 'NA-生產',   message: '[istio] xDS push: 24 endpoints updated in 82ms' },
  { level: 'INFO',  service: 'argocd',             cluster: '龍華-生產', message: '[argocd] Sync complete: app order-api, revision a1b2c3d, status=Synced' },
  { level: 'WARN',  service: 'kube-state-metrics', cluster: '煙台-生產', message: '[ksm] 3 PersistentVolumeClaim(s) in Pending state >5m', anomalyScore: 0.52 },
  { level: 'INFO',  service: 'horizontal-pod-autoscaler', cluster: '重慶-生產', message: '[hpa] payment-svc scaled: 3→5 replicas (CPU utilization 78%)' },
  { level: 'DEBUG', service: 'etcd',               cluster: '龍華-生產', message: '[etcd] Snapshot saved: size=1.2Gi, took 3.4s' },
]

export function getLogStream(
  page        = 0,
  pageSize    = 50,
  levelFilter?: string,
  clusterFilter?: string,
): LogStreamResponse {
  const s = getActiveScenario()

  // Merge scenario-specific logs + background filler, timestamped sequentially
  const allEntries: ScenarioLogEntry[] = [
    ...s.logs,
    ...BACKGROUND_LOGS,
    // pad to 200 by cycling background logs
    ...Array.from({ length: Math.max(0, 200 - s.logs.length - BACKGROUND_LOGS.length) }, (_, i) =>
      BACKGROUND_LOGS[i % BACKGROUND_LOGS.length]
    ),
  ]

  const entries: LogEntry[] = allEntries.map((e, i) => ({
    id:           `log-${Date.now()}-${i}`,
    timestamp:    ago((allEntries.length - i) * 6),   // 6s apart, newest last
    level:        e.level,
    service:      e.service,
    cluster:      e.cluster,
    namespace:    _namespaceFor(e.service),
    message:      e.message,
    traceId:      `trace-${Math.random().toString(36).slice(2, 14)}`,
    anomalyScore: e.anomalyScore ?? _defaultAnomaly(e.level),
  }))

  const filtered = entries
    .filter(l => !levelFilter   || l.level   === levelFilter)
    .filter(l => !clusterFilter || l.cluster === clusterFilter)
    .reverse()   // most recent first

  const start = page * pageSize
  return {
    logs:    filtered.slice(start, start + pageSize),
    total:   filtered.length,
    hasMore: start + pageSize < filtered.length,
    dataSource: 'mock',
  } as LogStreamResponse & { dataSource: string }
}

function _namespaceFor(service: string): string {
  if (['kube-apiserver','kube-scheduler','kube-controller','etcd','coredns'].includes(service)) return 'kube-system'
  if (['prometheus','alertmanager','kube-state-metrics','istio-pilot'].includes(service)) return 'monitoring'
  if (['ci-pipeline','ci-compiler','ci-runner'].includes(service)) return 'ci-cd'
  if (['postgres-main','postgres-replica'].includes(service)) return 'database'
  return 'production'
}

function _defaultAnomaly(level: LogEntry['level']): number {
  switch (level) {
    case 'CRITICAL': return 0.92 + Math.random() * 0.07
    case 'ERROR':    return 0.55 + Math.random() * 0.35
    case 'WARN':     return 0.30 + Math.random() * 0.30
    default:         return Math.random() * 0.20
  }
}

// ── Audit Report ─────────────────────────────────────────────
export function getAuditReport(clusterId: string): AuditReport {
  const s = getActiveScenario()
  const ovr = s.auditOverrides?.[clusterId]
  if (ovr) return { clusterId, period: '7d', score: ovr.score, metrics: ovr.metrics, generatedAt: now() }

  const cluster = applyOverrides(BASELINE_CLUSTERS, s.clusterOverrides)
    .find(c => c.id === clusterId)
  const isWarn   = (cluster?.status ?? 'normal') !== 'normal'
  const baseScore = isWarn ? rand(55, 74) : rand(88, 99)

  const metrics: AuditMetric[] = [
    { name: 'API 可用性',        value: isWarn ? 98.2 : 99.95, unit: '%',    baseline: 99.9, trend: isWarn ? 'down'   : 'stable', status: isWarn ? 'warning'  : 'good' },
    { name: 'P99 延遲',          value: rand(isWarn?350:80, isWarn?900:200),  unit: 'ms',   baseline: 300, trend: isWarn ? 'up'     : 'stable', status: isWarn ? 'warning'  : 'good' },
    { name: '錯誤率',            value: isWarn ? rand(8,25)/10 : rand(1,4)/10, unit: '%',   baseline: 1.0, trend: isWarn ? 'up'     : 'stable', status: isWarn ? 'critical' : 'good' },
    { name: 'Pod 重啟次數',      value: rand(isWarn?8:1, isWarn?30:4),        unit: '次/天', baseline: 5,  trend: isWarn ? 'up'     : 'stable', status: isWarn ? 'warning'  : 'good' },
    { name: 'Node 資源利用率',   value: rand(isWarn?70:30, isWarn?95:65),     unit: '%',    baseline: 70,  trend: isWarn ? 'up'     : 'stable', status: isWarn ? 'warning'  : 'good' },
    { name: 'PVC 使用率',        value: rand(isWarn?65:25, isWarn?95:60),     unit: '%',    baseline: 80,  trend: 'stable',                    status: 'good'  },
    { name: '安全漏洞掃描得分',  value: rand(85, 99),                         unit: '分',   baseline: 90,  trend: 'up',                        status: 'good'  },
    { name: '證書有效期',        value: rand(30, 365),                        unit: '天',   baseline: 30,  trend: 'down',                      status: rand(0,1) ? 'warning' : 'good' },
  ]
  return { clusterId, period: '7d', score: baseScore, metrics, generatedAt: now() }
}

// ── AI Chat mock responses ─────────────────────────────────────
const AI_RESPONSES: Record<string, string> = {
  default: '根據當前監控數據分析，已識別出以下潛在風險並提供處置建議...',
  io: '即時 I/O 消耗排行分析：\n\n1. **ci-compiler-882** — 142.5 MB/s ← 主要元兇\n2. **logger-agent-v4** — 98.2 MB/s\n3. **postgres-main** — 45.1 MB/s\n\n建議立即執行：\n```bash\nkubectl delete job ci-compiler-882 -n ci-cd\n```',
  drain: '已生成節點驅逐指令：\n```bash\nkubectl drain node-02 \\\n  --ignore-daemonsets \\\n  --delete-emptydir-data \\\n  --force \\\n  --grace-period=60\n```\n\n執行後 Pod 將遷移至健康節點，預計 2-3 分鐘完成。建議在低峰期執行並提前通知業務方。',
  cpu: 'CPU 高壓根因分析：\n\n- 當前 CPU 使用率 **88%**，超過告警閾值 80%\n- 主要消耗：**ci-compiler-882** 佔用 34 vCPU（namespace: ci-cd）\n- 建議設置 ResourceQuota：\n```yaml\napiVersion: v1\nkind: ResourceQuota\nmetadata:\n  name: ci-quota\n  namespace: ci-cd\nspec:\n  hard:\n    requests.cpu: "20"\n    limits.cpu: "20"\n```',
  mem: '記憶體洩漏分析：\n\n根據 Prometheus 指標 `container_memory_working_set_bytes`，**order-api v2.4.1** 記憶體使用量每小時增長 ~180MiB（正常應保持穩定）。\n\n**立即處置：**\n```bash\nkubectl rollout undo deployment/order-api -n production\n```\n\n**根本修復：** 排查 v2.4.1 連接池洩漏，設置 `memory: limit=2Gi`。',
  etcd: 'etcd 腦裂恢復步驟：\n\n```bash\n# 1. 確認 etcd 成員狀態\netcdctl member list --endpoints=https://127.0.0.1:2379\n\n# 2. 強制指定 leader（緊急恢復）\netcdctl endpoint status --write-out=table\n\n# 3. 重啟失聯成員\nsystemctl restart etcd\n\n# 4. 驗證 quorum 恢復\netcdctl endpoint health\n```\n\n⚠️ 注意：強制 leader 操作有數據丟失風險，建議先備份 etcd snapshot。',
  network: '網路故障診斷：\n\n```bash\n# 確認 BGP session 狀態\nbgpctl show neighbor 203.0.113.1\n\n# 測試跨區封包遺失\nping -c 100 -i 0.1 <na-cluster-ip>\n\n# 查看路由表\nip route show table main | grep default\n```\n\n臨時切換備用路由：\n```bash\nip route add 0.0.0.0/0 via 203.0.114.1 metric 50\n```',
}

export function getAiChatResponse(message: string, clusterId?: string): { message: { id: string; role: string; content: string; timestamp: string }; suggestedActions: string[] } {
  const m = message.toLowerCase()
  let content = AI_RESPONSES.default
  if (m.includes('io') || m.includes('磁碟') || m.includes('進程') || m.includes('i/o'))  content = AI_RESPONSES.io
  if (m.includes('drain') || m.includes('驅逐') || m.includes('kubectl'))                  content = AI_RESPONSES.drain
  if (m.includes('cpu') || m.includes('處理器'))                                           content = AI_RESPONSES.cpu
  if (m.includes('mem') || m.includes('記憶體') || m.includes('oom') || m.includes('leak')) content = AI_RESPONSES.mem
  if (m.includes('etcd') || m.includes('腦裂') || m.includes('leader') || m.includes('quorum')) content = AI_RESPONSES.etcd
  if (m.includes('network') || m.includes('網路') || m.includes('bgp') || m.includes('packet')) content = AI_RESPONSES.network
  return {
    message: { id: `msg-${Date.now()}`, role: 'assistant', content, timestamp: now() },
    suggestedActions: ['查看完整根因報告', '執行自動修復', '通知 On-Call 工程師'],
  }
}

// ── Active alert list (for diagnostics route) ─────────────────
export function getActiveAlerts(clusterId?: string) {
  const s = getActiveScenario()
  return clusterId
    ? s.alerts.filter(a => a.clusterId === clusterId)
    : s.alerts
}
