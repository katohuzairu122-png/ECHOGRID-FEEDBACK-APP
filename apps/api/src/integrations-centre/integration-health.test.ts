import { describe, expect, it } from 'vitest';
import { INTEGRATION_CATALOGUE } from './integration-catalogue';
import { deriveHealth, syntheticConnectionTest, type HistoryEvent } from './integration-health';

const P = (id: string) => INTEGRATION_CATALOGUE.find((p) => p.id === id)!;
const now = new Date('2026-12-03T12:00:00Z');
const ev = (kind: HistoryEvent['kind'], outcome: HistoryEvent['outcome'], daysAgo: number): HistoryEvent => ({ kind, outcome, createdAt: new Date(now.getTime() - daysAgo * 86_400_000) });

describe('CCP-FINAL-05 synthetic connection test', () => {
  it('passes only for a sandbox connection on a sandbox-capable provider and never claims a real provider works', () => {
    expect(syntheticConnectionTest(P('email_resend'), 'sandbox')).toEqual({ ok: true, mode: 'synthetic', detail: 'SANDBOX_OK' });
    expect(syntheticConnectionTest(P('email_resend'), 'not_connected').detail).toBe('NOT_CONNECTED');
    for (const s of ['pending_owner_activation', 'active', 'disabled'] as const) expect(syntheticConnectionTest(P('email_resend'), s)).toEqual({ ok: false, mode: 'synthetic', detail: 'REAL_PROVIDER_TEST_DISABLED' });
    expect(syntheticConnectionTest(P('storage_r2'), 'sandbox').detail).toBe('SANDBOX_NOT_SUPPORTED');
  });
});

describe('CCP-FINAL-05 health derivation', () => {
  it('is unknown until a synthetic test has run', () => {
    expect(deriveHealth([], now)).toEqual({ status: 'unknown', lastTestAt: null, lastTestOk: null, recentFailures: 0, lastFailureAt: null });
    expect(deriveHealth([ev('state_change', 'ok', 1)], now).status).toBe('unknown');
  });
  it('follows the latest test regardless of event order', () => {
    expect(deriveHealth([ev('synthetic_test', 'ok', 5), ev('synthetic_test', 'failed', 1)], now).status).toBe('degraded');
    expect(deriveHealth([ev('synthetic_test', 'failed', 5), ev('synthetic_test', 'ok', 1)], now).status).toBe('healthy');
    expect(deriveHealth([ev('synthetic_test', 'ok', 1), ev('synthetic_test', 'failed', 5)], now).status).toBe('healthy');
  });
  it('counts refused attempts and failed tests only inside the 30-day window', () => {
    const h = deriveHealth([ev('refused', 'failed', 2), ev('synthetic_test', 'failed', 10), ev('refused', 'failed', 40), ev('state_change', 'ok', 1)], now);
    expect(h.recentFailures).toBe(2);
    expect(h.lastFailureAt).toBe(new Date(now.getTime() - 2 * 86_400_000).toISOString());
  });
  it('ignores events dated in the future', () => {
    expect(deriveHealth([ev('refused', 'failed', -1)], now).recentFailures).toBe(0);
  });
});
