// ============================================================
// NEXTOPS – Demo Mode Store
// In-memory singleton flag (resets on redeploy, same pattern
// as _activeScenarioId in mockData.ts).
// Demo mode OFF by default → real data sources used.
// Demo mode ON  → all routes skip real adapters, use mock data.
// ============================================================

let _demoMode = false

export function getDemoMode(): boolean {
  return _demoMode
}

export function setDemoMode(enabled: boolean): void {
  _demoMode = enabled
  console.log(`[demoStore] demo mode → ${enabled ? 'ON (mock data)' : 'OFF (real data)'}`)
}
