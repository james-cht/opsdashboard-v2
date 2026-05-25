#!/usr/bin/env node
// ============================================================
// NEXTOPS v2 – DB Migration Runner
// Usage: node scripts/db-migrate.mjs
// Reads migrations/*.sql in order and applies them.
// Safe to re-run (all CREATE TABLE use IF NOT EXISTS).
// Set DATABASE_URL=postgres://... for PostgreSQL,
// or leave unset to use SQLite at ./data/nextops.db
// ============================================================
import { readFileSync, readdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')

const dbUrl = process.env.DATABASE_URL ?? ''

// ── Seed data builder ────────────────────────────────────────
import bcrypt from 'bcryptjs'

async function getSeedStatements() {
  const NOW = new Date().toISOString()
  const SALT_ROUNDS = 10

  const users = [
    { id: 'u-admin-001', username: 'admin',  display_name: '系統管理員', email: 'admin@nextops.local',  role: 'admin',    password: 'admin123',  department: 'SRE Platform', note: '預設超級管理員', initials: '管理' },
    { id: 'u-eng-001',   username: 'alice',  display_name: 'Alice Chen', email: 'alice@nextops.local',  role: 'engineer', password: 'alice123',  department: 'SRE', initials: 'AC' },
    { id: 'u-ops-001',   username: 'bob',    display_name: 'Bob Lin',    email: 'bob@nextops.local',    role: 'operator', password: 'bob123',    department: 'NOC', initials: 'BL' },
    { id: 'u-view-001',  username: 'carol',  display_name: 'Carol Wang', email: 'carol@nextops.local',  role: 'viewer',   password: 'carol123',  department: 'Management', initials: 'CW' },
    { id: 'u-eng-002',   username: 'david',  display_name: 'David Wu',   email: 'david@nextops.local',  role: 'engineer', password: 'david123',  department: 'Platform', note: '帳號已停用（離職）', enabled: 0, initials: 'DW' },
  ]

  const authMethods = [
    { user_id: 'u-admin-001', type: 'local',  enabled: 1 },
    { user_id: 'u-admin-001', type: 'totp',   enabled: 0, totp_secret: 'JBSWY3DPEHPK3PXP', totp_verified: 0 },
    { user_id: 'u-eng-001',   type: 'local',  enabled: 1 },
    { user_id: 'u-eng-001',   type: 'totp',   enabled: 1, totp_secret: 'JBSWY3DPEHPK3PXP', totp_verified: 1 },
    { user_id: 'u-ops-001',   type: 'local',  enabled: 1 },
    { user_id: 'u-ops-001',   type: 'ad',     enabled: 1, external_id: 'CN=Bob Lin,OU=NOC,DC=company,DC=com' },
    { user_id: 'u-view-001',  type: 'local',  enabled: 1 },
    { user_id: 'u-view-001',  type: 'gitlab', enabled: 1, external_id: '88421', external_email: 'carol@company.gitlab.com' },
    { user_id: 'u-eng-002',   type: 'local',  enabled: 1 },
  ]

  const defaultAuthSettings = {
    methods_json: JSON.stringify([
      { type: 'local', enabled: true },
      { type: 'totp', enabled: true, issuer: 'NEXTOPS', digits: 6, period: 30 },
      { type: 'ad',   enabled: false, ldapUrl: 'ldap://dc.company.com:389',
        bindDn: 'CN=svc-nextops,OU=ServiceAccounts,DC=company,DC=com',
        baseDn: 'DC=company,DC=com', usernameAttr: 'sAMAccountName',
        groupAttr: 'memberOf', tlsEnabled: false, defaultRole: 'operator' },
      { type: 'gitlab', enabled: false, instanceUrl: 'https://gitlab.company.com',
        clientId: '', clientSecret: '', callbackUrl: 'https://nextops.company.com/auth/gitlab/callback',
        defaultRole: 'operator', allowedGroups: [] },
    ]),
    session_ttl_ms: 28800000,
    max_failed: 5,
    lockout_ms: 900000,
    require_mfa_roles: '[]',
  }

  const stmts = []

  for (const u of users) {
    const hash = await bcrypt.hash(u.password, SALT_ROUNDS)
    stmts.push(
      `INSERT OR IGNORE INTO users (id,username,display_name,email,role,enabled,department,note,avatar_initials,created_at,updated_at) VALUES ('${u.id}','${u.username}','${u.display_name}','${u.email}','${u.role}',${u.enabled ?? 1},'${u.department ?? ''}','${u.note ?? ''}','${u.initials}','${NOW}','${NOW}')`,
      `INSERT OR IGNORE INTO user_passwords (user_id,hash,updated_at) VALUES ('${u.id}','${hash}','${NOW}')`,
    )
  }

  for (const m of authMethods) {
    stmts.push(
      `INSERT OR IGNORE INTO user_auth_methods (user_id,type,enabled,totp_secret,totp_verified,external_id,external_email) VALUES ('${m.user_id}','${m.type}',${m.enabled},${m.totp_secret ? `'${m.totp_secret}'` : 'NULL'},${m.totp_verified ?? 0},${m.external_id ? `'${m.external_id}'` : 'NULL'},${m.external_email ? `'${m.external_email}'` : 'NULL'})`
    )
  }

  stmts.push(
    `INSERT OR IGNORE INTO auth_settings (id,methods_json,session_ttl_ms,max_failed,lockout_ms,require_mfa_roles) VALUES (1,'${defaultAuthSettings.methods_json.replace(/'/g, "''")}',${defaultAuthSettings.session_ttl_ms},${defaultAuthSettings.max_failed},${defaultAuthSettings.lockout_ms},'${defaultAuthSettings.require_mfa_roles}')`,
    `INSERT OR IGNORE INTO app_settings (key,value,updated_at) VALUES ('demo_mode','false','${NOW}')`,
    `INSERT OR IGNORE INTO app_settings (key,value,updated_at) VALUES ('dify_api_key','','${NOW}')`,
    `INSERT OR IGNORE INTO app_settings (key,value,updated_at) VALUES ('proxy_enabled','false','${NOW}')`,
    `INSERT OR IGNORE INTO app_settings (key,value,updated_at) VALUES ('proxy_https','','${NOW}')`,
    `INSERT OR IGNORE INTO app_settings (key,value,updated_at) VALUES ('proxy_http','','${NOW}')`,
    `INSERT OR IGNORE INTO app_settings (key,value,updated_at) VALUES ('proxy_no_proxy','localhost,127.0.0.1','${NOW}')`,
  )

  return stmts
}

// ── Main ──────────────────────────────────────────────────────
async function main() {
  console.log('[migrate] Starting…')

  const migrationsDir = join(ROOT, 'migrations')
  const files = readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort()

  if (dbUrl.startsWith('postgres://') || dbUrl.startsWith('postgresql://')) {
    // ── PostgreSQL path ────────────────────────────────────────
    const pg = (await import('pg')).default
    const { Pool } = pg
    const pool = new Pool({ connectionString: dbUrl,
      ssl: dbUrl.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined })

    for (const file of files) {
      console.log(`[migrate] Applying ${file}…`)
      const sql = readFileSync(join(migrationsDir, file), 'utf-8')
      // Strip pure-comment lines, split on semicolons
      const stmts = sql.split(';').map(s => s.trim()).filter(s => s && !s.replace(/--.*$/gm, '').trim() === false && !s.startsWith('--'))
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        for (const stmt of stmts) {
          const clean = stmt.replace(/--.*$/gm, '').trim()
          if (clean) await client.query(clean)
        }
        await client.query('COMMIT')
      } catch (e) {
        await client.query('ROLLBACK')
        throw e
      } finally { client.release() }
      console.log(`[migrate] ✓ ${file}`)
    }

    // Seed
    console.log('[migrate] Seeding…')
    const seeds = await getSeedStatements()
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      for (const stmt of seeds) {
        // Convert SQLite INSERT OR IGNORE → PostgreSQL ON CONFLICT DO NOTHING
        const pgStmt = stmt
          .replace(/INSERT OR IGNORE INTO/g, 'INSERT INTO')
          .replace(/ON CONFLICT\([^)]+\) DO UPDATE SET/g, (m) => m) // keep upserts
          + ' ON CONFLICT DO NOTHING'
        // If already has ON CONFLICT clause, don't append another
        const finalStmt = stmt.includes('ON CONFLICT') ? stmt : pgStmt
        await client.query(finalStmt.replace(/\bINSERT OR IGNORE INTO\b/g, 'INSERT INTO'))
      }
      await client.query('COMMIT')
    } catch (e) { await client.query('ROLLBACK'); throw e }
    finally { client.release() }
    await pool.end()

  } else {
    // ── SQLite path ─────────────────────────────────────────────
    const BetterSqlite = (await import('better-sqlite3')).default
    const { mkdirSync } = await import('fs')
    const path = process.env.SQLITE_PATH ?? join(ROOT, 'data', 'nextops.db')
    mkdirSync(dirname(path), { recursive: true })
    const db = BetterSqlite(path)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    console.log(`[migrate] SQLite → ${path}`)

    for (const file of files) {
      console.log(`[migrate] Applying ${file}…`)
      const sql = readFileSync(join(migrationsDir, file), 'utf-8')
      // SQLite can exec entire SQL file at once
      db.exec(sql)
      console.log(`[migrate] ✓ ${file}`)
    }

    // Seed
    console.log('[migrate] Seeding…')
    const seeds = await getSeedStatements()
    const seedTx = db.transaction(() => {
      for (const stmt of seeds) {
        db.exec(stmt)
      }
    })
    seedTx()
    db.close()
  }

  console.log('[migrate] Done ✓')
}

main().catch(err => { console.error('[migrate] FAILED:', err); process.exit(1) })
