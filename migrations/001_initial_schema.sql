-- ============================================================
-- NEXTOPS v2 – Initial Schema
-- Compatible with PostgreSQL (production) and SQLite (standalone)
-- Run via: npm run db:migrate
-- ============================================================

-- ── Users ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id              TEXT        PRIMARY KEY,
  username        TEXT        NOT NULL UNIQUE,
  display_name    TEXT        NOT NULL,
  email           TEXT        NOT NULL UNIQUE,
  role            TEXT        NOT NULL DEFAULT 'viewer',
  enabled         INTEGER     NOT NULL DEFAULT 1,
  department      TEXT,
  note            TEXT,
  avatar_initials TEXT        NOT NULL DEFAULT '?',
  last_login_at   TEXT,
  last_login_method TEXT,
  created_at      TEXT        NOT NULL,
  updated_at      TEXT        NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_email    ON users(email);

-- ── User auth methods (one row per user+method combo) ─────────
CREATE TABLE IF NOT EXISTS user_auth_methods (
  user_id         TEXT        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type            TEXT        NOT NULL,
  enabled         INTEGER     NOT NULL DEFAULT 0,
  totp_secret     TEXT,
  totp_verified   INTEGER     NOT NULL DEFAULT 0,
  external_id     TEXT,
  external_email  TEXT,
  PRIMARY KEY (user_id, type)
);

CREATE INDEX IF NOT EXISTS idx_uam_user_id ON user_auth_methods(user_id);

-- ── Passwords (bcrypt hashes) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS user_passwords (
  user_id         TEXT        PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  hash            TEXT        NOT NULL,
  updated_at      TEXT        NOT NULL
);

-- ── Sessions ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sessions (
  token           TEXT        PRIMARY KEY,
  user_id         TEXT        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  username        TEXT        NOT NULL,
  role            TEXT        NOT NULL,
  auth_method     TEXT        NOT NULL,
  iat             INTEGER     NOT NULL,
  exp             INTEGER     NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_exp     ON sessions(exp);

-- ── TOTP challenges (short-lived) ─────────────────────────────
CREATE TABLE IF NOT EXISTS totp_challenges (
  token           TEXT        PRIMARY KEY,
  user_id         TEXT        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exp             INTEGER     NOT NULL
);

-- ── Brute-force tracking ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS login_attempts (
  username_key    TEXT        PRIMARY KEY,
  count           INTEGER     NOT NULL DEFAULT 0,
  locked_until    INTEGER     NOT NULL DEFAULT 0
);

-- ── Auth settings (single-row) ────────────────────────────────
CREATE TABLE IF NOT EXISTS auth_settings (
  id                  INTEGER PRIMARY KEY DEFAULT 1,
  methods_json        TEXT    NOT NULL,
  session_ttl_ms      INTEGER NOT NULL DEFAULT 28800000,
  max_failed          INTEGER NOT NULL DEFAULT 5,
  lockout_ms          INTEGER NOT NULL DEFAULT 900000,
  require_mfa_roles   TEXT    NOT NULL DEFAULT '[]'
);

-- ── App settings KV (replaces runtimeStore + demoStore) ───────
CREATE TABLE IF NOT EXISTS app_settings (
  key             TEXT        PRIMARY KEY,
  value           TEXT        NOT NULL,
  updated_at      TEXT        NOT NULL
);

-- ── Audit log ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS audit_log (
  id              INTEGER     PRIMARY KEY AUTOINCREMENT,
  ts              TEXT        NOT NULL,
  user_id         TEXT,
  username        TEXT,
  action          TEXT        NOT NULL,
  target_id       TEXT,
  details         TEXT,
  ip              TEXT,
  result          TEXT        NOT NULL DEFAULT 'ok'
);

CREATE INDEX IF NOT EXISTS idx_audit_ts      ON audit_log(ts);
CREATE INDEX IF NOT EXISTS idx_audit_user_id ON audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_action  ON audit_log(action);
