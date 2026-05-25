// ============================================================
// NEXTOPS v2 – Database Abstraction Layer
// Unified interface implemented by both PG and SQLite adapters.
// Select backend via DATABASE_URL env var:
//   postgres://...  → PostgreSQL (production)
//   (unset/other)   → SQLite at ./data/nextops.db (standalone)
// ============================================================

export interface DbRow { [col: string]: unknown }

/** Minimal async query interface — both adapters expose this */
export interface DbClient {
  /** Run a SELECT, returns array of rows */
  query<T extends DbRow = DbRow>(sql: string, params?: unknown[]): Promise<T[]>
  /** Run INSERT / UPDATE / DELETE, returns affected-rows count */
  exec(sql: string, params?: unknown[]): Promise<number>
  /** Run a DDL block (CREATE TABLE …) — no params, no return */
  run(sql: string): Promise<void>
  /** Close connections (call on process exit) */
  close(): Promise<void>
}

// ── Singleton ────────────────────────────────────────────────
let _db: DbClient | null = null

export async function getDb(): Promise<DbClient> {
  if (_db) return _db

  const url = process.env.DATABASE_URL ?? ''

  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    const { PgAdapter } = await import('./pgAdapter.js')
    _db = new PgAdapter(url)
    console.log('[db] Using PostgreSQL adapter')
  } else {
    const { SqliteAdapter } = await import('./sqliteAdapter.js')
    const path = process.env.SQLITE_PATH ?? './data/nextops.db'
    _db = new SqliteAdapter(path)
    console.log(`[db] Using SQLite adapter at ${path}`)
  }

  return _db
}

/** Called by db:migrate script to run raw SQL */
export async function runMigrations(sqlText: string): Promise<void> {
  const db = await getDb()
  // Split on double-newline-separated statements; skip blank/comment-only blocks
  const stmts = sqlText
    .split(/;\s*\n/)
    .map(s => s.trim())
    .filter(s => s.length > 0 && !s.startsWith('--'))
  for (const stmt of stmts) {
    await db.run(stmt)
  }
}
