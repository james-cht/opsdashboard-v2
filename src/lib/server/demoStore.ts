// ============================================================
// NEXTOPS v2 – Demo Mode Store (DB-backed)
// Persists demo_mode flag in the app_settings table.
// ============================================================
import { getDb } from './db/index.js'

export async function getDemoMode(): Promise<boolean> {
  const db = await getDb()
  const rows = await db.query<{ value: string }>(
    "SELECT value FROM app_settings WHERE key = 'demo_mode'"
  )
  return rows[0]?.value === 'true'
}

export async function setDemoMode(enabled: boolean): Promise<void> {
  const db = await getDb()
  const ts = new Date().toISOString()
  await db.exec(
    `INSERT INTO app_settings (key,value,updated_at) VALUES ('demo_mode',?,?)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
    [String(enabled), ts]
  )
  console.log(`[demoStore] demo mode → ${enabled ? 'ON (mock data)' : 'OFF (real data)'}`)
}
