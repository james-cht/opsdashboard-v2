// ============================================================
// NEXTOPS v2 – Type Definitions
// ============================================================

// ── API Response Envelope ────────────────────────────────────
export interface ApiResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: number;
  timestamp: string;
}

// ── Cluster ──────────────────────────────────────────────────
export interface ResourceMetrics {
  cpu: string;
  mem: string;
  disk: string;
}

export interface Cluster {
  id: string;
  name: string;
  region: string;
  type: string;
  k8s: ResourceMetrics;
  node: ResourceMetrics;
  nodes: string;
  alerts: number;
  status: 'normal' | 'warning' | 'critical';
}

// ── Dashboard ─────────────────────────────────────────────────
export interface DashboardSummary {
  totalClusters: number;
  activeClusters: number;
  totalAlerts: number;
  criticalAlerts: number;
  logAnomaly: number;
  pipelineSuccess: number;
  timeoutPipelines: number;
}

export interface DashboardData {
  summary: DashboardSummary;
  clusters: Cluster[];
  dataSource?: string;
  dataError?: { source: string; message: string };
  timeRange?: string;
}

// ── Diagnostic Report ────────────────────────────────────────
export interface DiagnosticRca {
  title: string;
  severity: 'critical' | 'warning' | 'info';
  correlation: string;
  confidence: number;
}

export interface DrillPoint {
  ts: string;
  val: number;
  isAnomaly?: boolean;
}

export interface IoProcess {
  pid: number;
  name: string;
  cpu: string;
  mem: string;
  io: string;
  highlight?: boolean;
}

export interface DiagnosticReport {
  clusterId: string;
  envName: string;
  generatedAt: string;
  severity: 'critical' | 'warning' | 'info';
  rca: DiagnosticRca;
  recommendations: string[];
  drillDown?: DrillPoint[];
  ioProcesses?: IoProcess[];
  dataSource?: string;
  dataError?: { source: string; message: string };
}

// ── Log Stream ───────────────────────────────────────────────
export type LogLevel = 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL' | 'DEBUG';

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  cluster: string;
  service: string;
  namespace?: string;
  message: string;
  traceId?: string;
  anomalyScore?: number;
}

export interface LogStreamResponse {
  logs: LogEntry[];
  total: number;
  hasMore: boolean;
  dataSource?: string;
  dataError?: { source: string; message: string };
  timeRange?: string;
}

// ── Audit ─────────────────────────────────────────────────────
export interface AuditMetric {
  name: string;
  value: string;
  unit?: string;
  baseline?: string;
  status: 'good' | 'warning' | 'critical';
}

export interface AuditReport {
  clusterId: string;
  envName: string;
  score: number;
  generatedAt: string;
  metrics: AuditMetric[];
  dataSource?: string;
}

// ── Chat ──────────────────────────────────────────────────────
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface ChatRequest {
  message: string;
  clusterId?: string;
  history?: ChatMessage[];
}

export interface ChatResponse {
  message: ChatMessage;
  suggestedActions?: string[];
  dataSource?: string;
}

// ── Scenario ─────────────────────────────────────────────────
export interface ScenarioInfo {
  id: string;
  label: string;
  description: string;
  icon: string;
  color: string;
  active: boolean;
}

// ── Config ───────────────────────────────────────────────────
export interface AppConfig {
  prometheusUrl: string;
  esUrl: string;
  difyBaseUrl: string;
  difyApiKeySet: boolean;
  runtimeDifyKeySet: boolean;
  prometheusEnabled: boolean;
  esEnabled: boolean;
  aiEnabled: boolean;
  refreshIntervalMs: number;
  demoMode: boolean;
  proxyEnabled: boolean;
  proxyHttps?: string;
  proxyHttp?: string;
  proxyNoProxy?: string;
}

// ── Alert ─────────────────────────────────────────────────────
export interface AlertItem {
  id: string;
  clusterId: string;
  alertname: string;
  summary: string;
  description: string;
  severity: 'critical' | 'warning' | 'info';
  namespace?: string;
  pod?: string;
  node?: string;
  firedAt: string;
}
