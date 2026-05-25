// ============================================================
// NEXTOPS – Prometheus Adapter
// Real queries with graceful fallback to mock data
// v4.4: uses proxyFetch() for proxy-aware HTTP calls
// ============================================================
import type { AppConfig } from './config';
import type { Cluster, ResourceMetrics } from '$lib/types';
import { CLUSTER_DEFS, getDashboardData } from './mockData';
import { proxyFetch } from './proxyFetch';

// ── Prometheus query helper ──────────────────────────────────
async function promQuery(
  baseUrl: string,
  query: string,
  timeoutMs: number,
): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${baseUrl}/api/v1/query?query=${encodeURIComponent(query)}`;
    const res = await proxyFetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const json = await res.json() as { status: string; data: { result: Array<{ value: [number, string] }> } };
    if (json.status !== 'success') return null;
    const val = json.data.result[0]?.value[1];
    return val !== undefined ? parseFloat(val) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ── Time range string → seconds ──────────────────────────────
function timeRangeToSeconds(tr: string): number {
  const map: Record<string, number> = {
    '5m': 300, '15m': 900, '30m': 1800,
    '1h': 3600, '3h': 10800, '6h': 21600,
    '12h': 43200, '24h': 86400, '7d': 604800,
  };
  return map[tr] ?? 3600;
}

// ── Range query (for trend/drilldown charts) ─────────────────
// timeRangeOverride: optional explicit window (e.g. '6h') — overrides
// the default points*stepMs calculation when provided.
async function promQueryRange(
  baseUrl: string,
  query: string,
  points: number,
  stepMs: number,
  timeoutMs: number,
  timeRangeOverride?: string,
): Promise<number[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const end = Math.floor(Date.now() / 1000);
    let start: number;
    let step: number;
    if (timeRangeOverride) {
      const windowSec = timeRangeToSeconds(timeRangeOverride);
      start = end - windowSec;
      // Auto-size step so we always get ~points data points
      step  = Math.max(1, Math.floor(windowSec / points));
    } else {
      start = end - (points * stepMs / 1000);
      step  = Math.floor(stepMs / 1000);
    }
    const url = `${baseUrl}/api/v1/query_range?query=${encodeURIComponent(query)}&start=${start}&end=${end}&step=${step}`;
    const res = await proxyFetch(url, { signal: controller.signal });
    if (!res.ok) return [];
    const json = await res.json() as { status: string; data: { result: Array<{ values: Array<[number, string]> }> } };
    if (json.status !== 'success') return [];
    const series = json.data.result[0]?.values ?? [];
    return series.map(v => Math.round(parseFloat(v[1])));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

// ── Cluster label mapping ─────────────────────────────────────
// Maps our internal cluster IDs to Prometheus label values
// Adjust these to match your actual Prometheus label names
const CLUSTER_PROM_LABELS: Record<string, string> = {
  'lh-prod':   'longhua',
  'yt-prod':   'yantai',
  'cq-prod':   'chongqing',
  'vn-prod':   'vietnam',
  'na-prod':   'na',
  'cttv-prod': 'cttv',
};

// ── Fetch metrics for a single cluster ───────────────────────
async function fetchClusterMetrics(
  cfg: AppConfig,
  clusterId: string,
): Promise<{ k8s: ResourceMetrics; node: ResourceMetrics; alerts: number; nodes: string } | null> {
  const label = CLUSTER_PROM_LABELS[clusterId] ?? clusterId;

  // Run all queries in parallel for speed
  const [
    k8sCpu, k8sMem, k8sDisk,
    nodeCpu, nodeMem, nodeDisk,
    alerts,
    nodesReady, nodesTotal,
  ] = await Promise.all([
    // K8s CPU utilisation (percentage across cluster)
    promQuery(cfg.prometheusUrl,
      `avg(rate(container_cpu_usage_seconds_total{cluster="${label}",container!=""}[5m])) * 100`,
      cfg.prometheusTimeoutMs),
    // K8s Memory utilisation %
    promQuery(cfg.prometheusUrl,
      `avg(container_memory_usage_bytes{cluster="${label}",container!=""} / container_spec_memory_limit_bytes{cluster="${label}",container!=""} > 0) * 100`,
      cfg.prometheusTimeoutMs),
    // K8s PV Disk usage (aggregated)
    promQuery(cfg.prometheusUrl,
      `avg((kubelet_volume_stats_used_bytes{cluster="${label}"} / kubelet_volume_stats_capacity_bytes{cluster="${label}"}) > 0) * 100`,
      cfg.prometheusTimeoutMs),

    // Node CPU %
    promQuery(cfg.prometheusUrl,
      `avg(100 - (avg by(instance)(irate(node_cpu_seconds_total{cluster="${label}",mode="idle"}[5m])) * 100))`,
      cfg.prometheusTimeoutMs),
    // Node Memory %
    promQuery(cfg.prometheusUrl,
      `avg((1 - node_memory_MemAvailable_bytes{cluster="${label}"} / node_memory_MemTotal_bytes{cluster="${label}"}) * 100)`,
      cfg.prometheusTimeoutMs),
    // Node Disk %
    promQuery(cfg.prometheusUrl,
      `avg((1 - node_filesystem_avail_bytes{cluster="${label}",mountpoint="/"} / node_filesystem_size_bytes{cluster="${label}",mountpoint="/"}) * 100)`,
      cfg.prometheusTimeoutMs),

    // Active Prometheus alerts
    promQuery(cfg.prometheusUrl,
      `count(ALERTS{cluster="${label}",alertstate="firing"}) or vector(0)`,
      cfg.prometheusTimeoutMs),

    // Ready nodes
    promQuery(cfg.prometheusUrl,
      `sum(kube_node_status_condition{cluster="${label}",condition="Ready",status="true"})`,
      cfg.prometheusTimeoutMs),
    // Total nodes
    promQuery(cfg.prometheusUrl,
      `count(kube_node_info{cluster="${label}"})`,
      cfg.prometheusTimeoutMs),
  ]);

  // If all queries failed – signal caller to use mock
  const allNull = [k8sCpu, k8sMem, k8sDisk, nodeCpu, nodeMem, nodeDisk].every(v => v === null);
  if (allNull) return null;

  const fmt = (v: number | null, fallback: string) =>
    v !== null ? `${Math.min(Math.round(v), 100)}%` : fallback;

  const def = CLUSTER_DEFS.find(c => c.id === clusterId);

  return {
    k8s: {
      cpu:  fmt(k8sCpu,  def?.k8s.cpu  ?? '--'),
      mem:  fmt(k8sMem,  def?.k8s.mem  ?? '--'),
      disk: fmt(k8sDisk, def?.k8s.disk ?? '--'),
    },
    node: {
      cpu:  fmt(nodeCpu,  def?.node.cpu  ?? '--'),
      mem:  fmt(nodeMem,  def?.node.mem  ?? '--'),
      disk: fmt(nodeDisk, def?.node.disk ?? '--'),
    },
    alerts: alerts !== null ? Math.round(alerts) : (def?.alerts ?? 0),
    nodes: (nodesReady !== null && nodesTotal !== null)
      ? `${Math.round(nodesReady)}/${Math.round(nodesTotal)}`
      : (def?.nodes ?? '--'),
  };
}

// ── Summary metrics (global KPIs) ────────────────────────────
async function fetchSummaryMetrics(cfg: AppConfig, timeRange = '1h') {
  // For PromQL range selectors we clamp to sensible window (max 24h avoids cardinality issues)
  const windowSec = Math.min(timeRangeToSeconds(timeRange), 86400);
  const promWindow = windowSec >= 3600
    ? `${Math.floor(windowSec / 3600)}h`
    : `${Math.floor(windowSec / 60)}m`;

  const [logAnomaly, pipelineSuccess, timeoutPipelines, alertTrend] = await Promise.all([
    // Log anomaly rate (% of error logs in selected window)
    promQuery(cfg.prometheusUrl,
      `100 - (sum(rate(log_messages_total{level=~"error|critical"}[${promWindow}])) / sum(rate(log_messages_total[${promWindow}])) * 100)`,
      cfg.prometheusTimeoutMs),
    // Pipeline success rate
    promQuery(cfg.prometheusUrl,
      `sum(rate(cicd_pipeline_runs_total{status="success"}[${promWindow}])) / sum(rate(cicd_pipeline_runs_total[${promWindow}])) * 100`,
      cfg.prometheusTimeoutMs),
    // Timeout pipelines (>5m)
    promQuery(cfg.prometheusUrl,
      `count(cicd_pipeline_duration_seconds > 300) or vector(0)`,
      cfg.prometheusTimeoutMs),
    // Alert trend over selected time range — ~12 data points
    promQueryRange(cfg.prometheusUrl,
      `count(ALERTS{alertstate="firing"}) or vector(0)`,
      12, 3600_000, cfg.prometheusTimeoutMs, timeRange),
  ]);

  return { logAnomaly, pipelineSuccess, timeoutPipelines, alertTrend };
}

// ── Public: get full dashboard data ──────────────────────────
export async function getPrometheusData(cfg: AppConfig, timeRange = '1h') {
  // Try to fetch summary first to check connectivity
  const summaryRaw = await fetchSummaryMetrics(cfg, timeRange);
  const summaryWorking = Object.values(summaryRaw).some(v =>
    Array.isArray(v) ? v.length > 0 : v !== null);

  const mock = getDashboardData();

  const summary = {
    logAnomaly:       summaryRaw.logAnomaly       ?? mock.summary.logAnomaly,
    pipelineSuccess:  summaryRaw.pipelineSuccess  ?? mock.summary.pipelineSuccess,
    timeoutPipelines: summaryRaw.timeoutPipelines ?? mock.summary.timeoutPipelines,
    alertTrend:       summaryRaw.alertTrend?.length > 0
      ? summaryRaw.alertTrend
      : mock.summary.alertTrend,
  };

  // Fetch all clusters in parallel
  const clusterResults = await Promise.all(
    CLUSTER_DEFS.map(async (def) => {
      const metrics = await fetchClusterMetrics(cfg, def.id);
      if (!metrics) return def; // use mock

      const status: 'normal' | 'warning' | 'critical' = (() => {
        const cpuN = parseInt(metrics.k8s.cpu);
        const memN = parseInt(metrics.k8s.mem);
        if (cpuN >= 95 || memN >= 95 || metrics.alerts >= 5) return 'critical';
        if (cpuN >= 80 || memN >= 85 || metrics.alerts >= 1) return 'warning';
        return 'normal';
      })();

      return { ...def, ...metrics, status };
    })
  );

  return {
    summary,
    clusters: clusterResults,
    lastUpdated: new Date().toISOString(),
    dataSource: summaryWorking ? 'prometheus' : 'mock',
  };
}

// ── Public: get drill-down metrics for report ─────────────────
export async function getPrometheusDrillDown(
  cfg: AppConfig,
  clusterId: string,
): Promise<{ drillDown: number[]; ioProcesses: Array<{ name: string; value: string; unit: string; highlight?: boolean }> }> {
  const label = CLUSTER_PROM_LABELS[clusterId] ?? clusterId;

  const [drillDown, ioTop] = await Promise.all([
    // IO wait over last 60 min, 24 data points
    promQueryRange(cfg.prometheusUrl,
      `avg(rate(node_disk_io_time_seconds_total{cluster="${label}"}[2m])) * 100`,
      24, 150_000, cfg.prometheusTimeoutMs),
    // Top disk I/O consumers via container
    promQuery(cfg.prometheusUrl,
      `topk(5, sum by(container) (rate(container_fs_reads_bytes_total{cluster="${label}",container!=""}[5m]) + rate(container_fs_writes_bytes_total{cluster="${label}",container!=""}[5m])))`,
      cfg.prometheusTimeoutMs),
  ]);

  // For top processes we'd normally use a range query; fall back to mock values
  const mockIO = [
    { name: 'logger-agent-v4',  value: '145.2', unit: 'MB/s' },
    { name: 'ci-compiler-882',  value: '112.5', unit: 'MB/s', highlight: true },
    { name: 'postgres-main',    value: '42.1',  unit: 'MB/s' },
    { name: 'fluentd-forwarder',value: '28.7',  unit: 'MB/s' },
    { name: 'prometheus-tsdb',  value: '11.3',  unit: 'MB/s' },
  ];

  return {
    drillDown: drillDown.length > 0 ? drillDown : Array.from({ length: 24 }, (_, i) =>
      i > 18 ? 60 + Math.floor(Math.random() * 30) : 10 + Math.floor(Math.random() * 35)),
    ioProcesses: mockIO,
  };
}
