// ============================================================
// NEXTOPS – Elasticsearch Adapter
// Real log queries with Basic Auth + graceful fallback
// v4.4: uses proxyFetch() for proxy-aware HTTP calls
// ============================================================
import type { AppConfig } from './config';
import type { LogEntry, LogLevel } from '$lib/types';
import { getLogStream as getMockLogs } from './mockData';
import { proxyFetch } from './proxyFetch';

interface EsHit {
  _id: string;
  _source: {
    '@timestamp'?: string;
    timestamp?: string;
    level?: string;
    log?: { level?: string };
    severity?: string;
    service?: { name?: string };
    'service.name'?: string;
    kubernetes?: {
      namespace_name?: string;
      labels?: { app?: string };
      cluster?: { name?: string };
    };
    message?: string;
    log_message?: string;
    trace?: { id?: string };
    anomaly_score?: number;
  };
}

// ── Build Basic Auth header ───────────────────────────────────
function authHeader(username: string, password: string): string {
  // btoa is available in CF Workers
  return `Basic ${btoa(`${username}:${password}`)}`;
}

// ── Normalize an ES hit to LogEntry ──────────────────────────
function normalizeHit(hit: EsHit): LogEntry {
  const s = hit._source;
  const ts = s['@timestamp'] ?? s.timestamp ?? new Date().toISOString();
  const rawLevel = (s.level ?? s.log?.level ?? s.severity ?? 'INFO').toUpperCase();
  const level: LogLevel = ['INFO','WARN','WARNING','ERROR','CRITICAL','DEBUG'].includes(rawLevel)
    ? (rawLevel === 'WARNING' ? 'WARN' : rawLevel as LogLevel)
    : 'INFO';
  const svc   = s.service?.name ?? s['service.name'] ?? s.kubernetes?.labels?.app ?? 'unknown';
  const ns    = s.kubernetes?.namespace_name ?? 'default';
  const cluster = s.kubernetes?.cluster?.name ?? 'unknown';
  const msg   = s.message ?? s.log_message ?? '';
  const aScore = typeof s.anomaly_score === 'number' ? s.anomaly_score : undefined;

  return {
    id:           hit._id,
    timestamp:    ts,
    level,
    service:      svc,
    cluster,
    namespace:    ns,
    message:      msg,
    traceId:      s.trace?.id,
    anomalyScore: aScore,
  };
}

// ── Time range string → ES date-math expression ─────────────
function timeRangeToEsMath(tr: string): string {
  // ES date-math: 'now-1h', 'now-7d', etc.
  const map: Record<string, string> = {
    '5m': 'now-5m', '15m': 'now-15m', '30m': 'now-30m',
    '1h': 'now-1h', '3h':  'now-3h',  '6h':  'now-6h',
    '12h': 'now-12h', '24h': 'now-24h', '7d': 'now-7d',
  };
  return map[tr] ?? 'now-1h';
}

// ── Public: query log stream ──────────────────────────────────
export async function queryElasticsearch(
  cfg: AppConfig,
  page       = 0,
  pageSize   = 50,
  levelFilter?:   string,
  clusterFilter?: string,
  timeRange  = '1h',
): Promise<{ logs: LogEntry[]; total: number; hasMore: boolean; dataSource: string; timeRange: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.esTimeoutMs);

  try {
    const gteExpr = timeRangeToEsMath(timeRange);
    const must: object[] = [
      { range: { '@timestamp': { gte: gteExpr, lte: 'now' } } },
    ];
    if (levelFilter && levelFilter !== '') {
      must.push({ term: { 'level': levelFilter.toLowerCase() } });
    }
    if (clusterFilter && clusterFilter !== '') {
      must.push({
        bool: {
          should: [
            { term:  { 'kubernetes.cluster.name': clusterFilter } },
            { match: { 'kubernetes.cluster.name': clusterFilter } },
          ],
        },
      });
    }

    const body = {
      from: page * pageSize,
      size: pageSize,
      query: { bool: { must } },
      sort: [{ '@timestamp': { order: 'desc' } }],
      _source: [
        '@timestamp','timestamp','level','log.level','severity',
        'message','log_message',
        'service.name','kubernetes.namespace_name',
        'kubernetes.labels.app','kubernetes.cluster.name',
        'trace.id','anomaly_score',
      ],
    };

    const res = await proxyFetch(`${cfg.esUrl}/${cfg.esIndexPattern}/_search`, {
      method:  'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': authHeader(cfg.esUsername, cfg.esPassword),
      },
      body:   JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`[ES] Query failed ${res.status}: ${errText.slice(0, 200)}`);
      throw new Error(`ES ${res.status}`);
    }

    const data = await res.json() as {
      hits: { total: { value: number } | number; hits: EsHit[] };
    };

    const total  = typeof data.hits.total === 'number'
      ? data.hits.total
      : data.hits.total.value;
    const logs   = data.hits.hits.map(normalizeHit);
    const hasMore = (page + 1) * pageSize < total;

    return { logs, total, hasMore, dataSource: 'elasticsearch', timeRange };
  } catch (err) {
    console.warn('[ES] Falling back to mock data:', String(err));
    const mock = getMockLogs(page, pageSize, levelFilter, clusterFilter);
    return { ...mock, dataSource: 'mock', timeRange };
  } finally {
    clearTimeout(timer);
  }
}

// ── Public: get anomaly summary from ES aggregation ──────────
export async function queryLogAnomalyRate(
  cfg: AppConfig,
  timeRange = '1h',
): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.esTimeoutMs);
  try {
    const gteExpr = timeRangeToEsMath(timeRange);
    const body = {
      size: 0,
      query: { range: { '@timestamp': { gte: gteExpr } } },
      aggs: {
        total:  { value_count: { field: '@timestamp' } },
        errors: { filter: { terms: { level: ['error','critical','warn'] } } },
      },
    };
    const res = await proxyFetch(`${cfg.esUrl}/${cfg.esIndexPattern}/_search`, {
      method:  'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': authHeader(cfg.esUsername, cfg.esPassword),
      },
      body:   JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json() as {
      aggregations: { total: { value: number }; errors: { doc_count: number } };
    };
    const total  = data.aggregations.total.value;
    const errors = data.aggregations.errors.doc_count;
    if (!total) return null;
    // Return "normal" rate (100 - error%)
    return Math.round((1 - errors / total) * 100);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
