// ============================================================
// NEXTOPS v2 – PostgreSQL Adapter
// Uses the 'pg' package (node-postgres) with a connection pool.
// ============================================================
import pg from 'pg'
import type { DbClient, DbRow } from './index.js'

const { Pool } = pg

export class PgAdapter implements DbClient {
  private pool: pg.Pool

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max:              10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl: connectionString.includes('sslmode=require') || connectionString.includes('sslmode=verify')
        ? { rejectUnauthorized: false }
        : undefined,
    })

    this.pool.on('error', (err) => {
      console.error('[pg] Unexpected pool error:', err.message)
    })
  }

  async query<T extends DbRow = DbRow>(sql: string, params: unknown[] = []): Promise<T[]> {
    // Convert SQLite-style ? placeholders to PG-style $1,$2,…
    let idx = 0
    const pgSql = sql.replace(/\?/g, () => `$${++idx}`)
    const client = await this.pool.connect()
    try {
      const res = await client.query<T>(pgSql, params)
      return res.rows
    } finally {
      client.release()
    }
  }

  async exec(sql: string, params: unknown[] = []): Promise<number> {
    let idx = 0
    const pgSql = sql.replace(/\?/g, () => `$${++idx}`)
    const client = await this.pool.connect()
    try {
      const res = await client.query(pgSql, params)
      return res.rowCount ?? 0
    } finally {
      client.release()
    }
  }

  async run(sql: string): Promise<void> {
    const client = await this.pool.connect()
    try {
      await client.query(sql)
    } finally {
      client.release()
    }
  }

  async close(): Promise<void> {
    await this.pool.end()
  }
}
