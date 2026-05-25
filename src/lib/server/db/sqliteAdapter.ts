// ============================================================
// NEXTOPS v2 – SQLite Adapter
// Uses 'better-sqlite3' (synchronous API wrapped in async).
// Creates the DB file and its parent directory automatically.
// ============================================================
import BetterSqlite3 from 'better-sqlite3'
import { mkdirSync } from 'fs'
import { dirname } from 'path'
import type { DbClient, DbRow } from './index.js'

export class SqliteAdapter implements DbClient {
  private db: BetterSqlite3.Database

  constructor(filePath: string) {
    // Ensure parent directory exists
    const dir = dirname(filePath)
    mkdirSync(dir, { recursive: true })

    this.db = new BetterSqlite3(filePath)

    // Performance & reliability settings
    this.db.pragma('journal_mode = WAL')      // Write-Ahead Logging for concurrent reads
    this.db.pragma('foreign_keys = ON')        // Enforce FK constraints
    this.db.pragma('synchronous = NORMAL')     // Balanced durability/speed
    this.db.pragma('cache_size = -16000')      // 16 MB page cache
    this.db.pragma('temp_store = MEMORY')
  }

  async query<T extends DbRow = DbRow>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...params) as T[]
  }

  async exec(sql: string, params: unknown[] = []): Promise<number> {
    const result = this.db.prepare(sql).run(...params)
    return result.changes
  }

  async run(sql: string): Promise<void> {
    this.db.exec(sql)
  }

  async close(): Promise<void> {
    this.db.close()
  }
}
