/**
 * CCP-FINAL-05: pure connection health and the SYNTHETIC connection test (no I/O, clock, network or credentials; times are passed in).
 * A synthetic test never contacts a provider. It only checks that a connection is in a state where a sandbox exercise is meaningful, so it can never prove that a real
 * provider works: a connection that is not a sandbox connection fails the test with a stable reason code (`REAL_PROVIDER_TEST_DISABLED`), not a guess.
 */
import type { ConnectionState, ProviderDefinition } from './integration-registry';

export interface SyntheticTestResult { ok: boolean; mode: 'synthetic'; detail: 'SANDBOX_OK' | 'NOT_CONNECTED' | 'REAL_PROVIDER_TEST_DISABLED' | 'SANDBOX_NOT_SUPPORTED' }

export function syntheticConnectionTest(provider: ProviderDefinition, state: ConnectionState): SyntheticTestResult {
  if (!provider.sandboxCapable && state === 'sandbox') return { ok: false, mode: 'synthetic', detail: 'SANDBOX_NOT_SUPPORTED' };
  if (state === 'sandbox') return { ok: true, mode: 'synthetic', detail: 'SANDBOX_OK' };
  if (state === 'not_connected') return { ok: false, mode: 'synthetic', detail: 'NOT_CONNECTED' };
  return { ok: false, mode: 'synthetic', detail: 'REAL_PROVIDER_TEST_DISABLED' };
}

export interface HistoryEvent { kind: 'state_change' | 'synthetic_test' | 'refused'; outcome: 'ok' | 'failed'; createdAt: Date }
export type HealthStatus = 'unknown' | 'healthy' | 'degraded';
export interface Health { status: HealthStatus; lastTestAt: string | null; lastTestOk: boolean | null; recentFailures: number; lastFailureAt: string | null }

export const HEALTH_WINDOW_MS = 30 * 86_400_000;

/**
 * Health from the history alone: `unknown` until a synthetic test has run; `healthy` when the latest test passed; `degraded` when the latest test failed. Refused attempts and
 * failed tests inside the window are counted as recent failures. Events may arrive in any order.
 */
export function deriveHealth(events: readonly HistoryEvent[], now: Date): Health {
  const tests = events.filter((e) => e.kind === 'synthetic_test').sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const failures = events.filter((e) => e.outcome === 'failed' && now.getTime() - e.createdAt.getTime() <= HEALTH_WINDOW_MS && e.createdAt.getTime() <= now.getTime());
  const lastFailure = failures.reduce<Date | null>((m, e) => (m === null || e.createdAt > m ? e.createdAt : m), null);
  const last = tests[0];
  return {
    status: !last ? 'unknown' : last.outcome === 'ok' ? 'healthy' : 'degraded',
    lastTestAt: last ? last.createdAt.toISOString() : null,
    lastTestOk: last ? last.outcome === 'ok' : null,
    recentFailures: failures.length,
    lastFailureAt: lastFailure ? lastFailure.toISOString() : null,
  };
}
