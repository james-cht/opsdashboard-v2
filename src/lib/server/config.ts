// ============================================================
// NEXTOPS – Centralized Configuration
// Clean Architecture: Config is loaded once at startup
// Priority: env vars > wrangler vars > defaults
//
// In K8s: mount Secrets as env vars (PROMETHEUS_URL, ES_PASSWORD…)
// In Docker: pass via --env-file or docker-compose env:
// Locally: edit .dev.vars (never commit)
// ============================================================

export interface AppConfig {
  // ── Prometheus ─────────────────────────────────────────────
  prometheusUrl:       string;
  prometheusTimeoutMs: number;

  // ── Elasticsearch ──────────────────────────────────────────
  esUrl:               string;
  esUsername:          string;
  esPassword:          string;
  esIndexPattern:      string;
  esTimeoutMs:         number;

  // ── Dify (LLM gateway) ─────────────────────────────────────
  difyBaseUrl:         string;
  difyApiKey:          string;
  difyWorkflowId:      string;
  difyUser:            string;

  // ── Application ────────────────────────────────────────────
  refreshIntervalMs:   number;
  logPageSize:         number;
  prometheusEnabled:   boolean;
  esEnabled:           boolean;
  aiEnabled:           boolean;

  // ── Auth ────────────────────────────────────────────────────
  jwtSecret:           string;   // HMAC signing secret for session tokens
  authEnabled:         boolean;  // false = bypass auth (dev mode)

  // ── Database ─────────────────────────────────────────────────
  // postgres://... → PostgreSQL  |  (unset) → SQLite ./data/nextops.db
  databaseUrl:         string;
  sqlitePath:          string;
}

// Cloudflare Workers environment binding type
export type Env = {
  PROMETHEUS_URL?:         string;
  PROMETHEUS_TIMEOUT_MS?:  string;
  ES_URL?:                 string;
  ES_USERNAME?:            string;
  ES_PASSWORD?:            string;
  ES_INDEX_PATTERN?:       string;
  ES_TIMEOUT_MS?:          string;
  DIFY_BASE_URL?:          string;
  DIFY_API_KEY?:           string;
  DIFY_WORKFLOW_ID?:       string;
  DIFY_USER?:              string;
  REFRESH_INTERVAL_MS?:    string;
  LOG_PAGE_SIZE?:          string;
  PROMETHEUS_ENABLED?:     string;
  ES_ENABLED?:             string;
  AI_ENABLED?:             string;
  // Auth
  JWT_SECRET?:             string;
  AUTH_ENABLED?:           string;
  // Database
  DATABASE_URL?:           string;
  SQLITE_PATH?:            string;
};

// ── Default production values ──────────────────────────────
const DEFAULTS: AppConfig = {
  prometheusUrl:       'http://10.157.181.158:20902',
  prometheusTimeoutMs: 8000,

  esUrl:               'http://10.157.181.151:39200',
  esUsername:          'elastic',
  esPassword:          '0ube27Ynw5bi225zdR4Fn0w7',
  esIndexPattern:      '*,-.*',
  esTimeoutMs:         8000,

  difyBaseUrl:         'https://aiot-dev.efoxconn.com',
  difyApiKey:          '',           // must be set via env / secret
  difyWorkflowId:      'workflows',
  difyUser:            'nextops-sre',

  refreshIntervalMs:   60_000,
  logPageSize:         50,
  prometheusEnabled:   true,
  esEnabled:           true,
  aiEnabled:           true,

  jwtSecret:           'nextops-dev-secret-change-in-prod',
  authEnabled:         true,

  databaseUrl:         '',
  sqlitePath:          './data/nextops.db',
};

/** Build config from Cloudflare Worker env bindings */
export function buildConfig(env: Env): AppConfig {
  const b = (key: string | undefined, fallback: boolean): boolean =>
    key === undefined ? fallback : key.toLowerCase() !== 'false';
  const n = (key: string | undefined, fallback: number): number => {
    const v = Number(key);
    return isNaN(v) ? fallback : v;
  };
  const s = (key: string | undefined, fallback: string): string =>
    key?.trim() || fallback;

  return {
    prometheusUrl:       s(env.PROMETHEUS_URL,        DEFAULTS.prometheusUrl),
    prometheusTimeoutMs: n(env.PROMETHEUS_TIMEOUT_MS, DEFAULTS.prometheusTimeoutMs),

    esUrl:               s(env.ES_URL,          DEFAULTS.esUrl),
    esUsername:          s(env.ES_USERNAME,      DEFAULTS.esUsername),
    esPassword:          s(env.ES_PASSWORD,      DEFAULTS.esPassword),
    esIndexPattern:      s(env.ES_INDEX_PATTERN, DEFAULTS.esIndexPattern),
    esTimeoutMs:         n(env.ES_TIMEOUT_MS,    DEFAULTS.esTimeoutMs),

    difyBaseUrl:         s(env.DIFY_BASE_URL,    DEFAULTS.difyBaseUrl),
    difyApiKey:          s(env.DIFY_API_KEY,     DEFAULTS.difyApiKey),
    difyWorkflowId:      s(env.DIFY_WORKFLOW_ID, DEFAULTS.difyWorkflowId),
    difyUser:            s(env.DIFY_USER,        DEFAULTS.difyUser),

    refreshIntervalMs:   n(env.REFRESH_INTERVAL_MS, DEFAULTS.refreshIntervalMs),
    logPageSize:         n(env.LOG_PAGE_SIZE,        DEFAULTS.logPageSize),
    prometheusEnabled:   b(env.PROMETHEUS_ENABLED,   DEFAULTS.prometheusEnabled),
    esEnabled:           b(env.ES_ENABLED,           DEFAULTS.esEnabled),
    aiEnabled:           b(env.AI_ENABLED,           DEFAULTS.aiEnabled),

    jwtSecret:           s(env.JWT_SECRET,           DEFAULTS.jwtSecret),
    authEnabled:         b(env.AUTH_ENABLED,         DEFAULTS.authEnabled),

    databaseUrl:         s(env.DATABASE_URL,         DEFAULTS.databaseUrl),
    sqlitePath:          s(env.SQLITE_PATH,          DEFAULTS.sqlitePath),
  };
}
