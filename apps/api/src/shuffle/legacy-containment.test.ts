import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { errorHandler } from '../lib/error-handler';
import type { Bindings } from '../config/env';
import { allowRetiredPrizeExecutionForHistoricalTests, isPrizeExecutionRetired, retiredPrizeExecution } from './legacy-containment';

const app = new Hono<{ Bindings: Bindings }>();
app.use('*', retiredPrizeExecution);
app.get('/history', (c) => c.json({ ok: true }));
app.post('/select', (c) => c.json({ ok: true }));
app.onError(errorHandler);

describe('TSH-D03 legacy prize-era containment', () => {
  it('is retired by default: reads stay available, every state change answers 409 SHUFFLE_PRIZE_RETIRED', async () => {
    expect(isPrizeExecutionRetired()).toBe(true);
    expect((await app.request('/history')).status).toBe(200);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const res = await app.request('/select', { method });
      expect(res.status, method).toBe(409);
    }
    const body = (await (await app.request('/select', { method: 'POST' })).json()) as { error: { code: string } };
    expect(body.error.code).toBe('SHUFFLE_PRIZE_RETIRED');
  });

  it('both legacy route groups mount the containment right after their gate', () => {
    for (const [file, group] of [['../platform/shuffle.routes.ts', 'platformShuffleRoutes'], ['../platform/shuffle-drop-link.routes.ts', 'platformShuffleDropRoutes']] as const) {
      const text = readFileSync(join(__dirname, file), 'utf8');
      expect(text).toContain(`${group}.use('*', retiredPrizeExecution)`);
      expect(text.indexOf(`${group}.use('*', retiredPrizeExecution)`)).toBeLessThan(text.indexOf(`${group}.post(`));
    }
  });

  it('the prize notification delivery service has no production caller, and nothing outside the legacy modules reads the prize tables', () => {
    const src = join(__dirname, '..');
    const files: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(dir)) { const p = join(dir, name); if (statSync(p).isDirectory()) walk(p); else if (/\.ts$/.test(name) && !/\.test\.ts$/.test(name)) files.push(p); } };
    walk(src);
    const legacy = /[\\/](shuffle|notifications[\\/]shuffle-notification-delivery\.service|platform[\\/]shuffle|platform[\\/]governance|db[\\/]schema|db[\\/]seed|governance|qualification|drops|customer-data|fraud|analytics[\\/]tentaship-analytics)/;
    const offenders = files.filter((f) => !legacy.test(f) && /ShuffleNotificationDeliveryService|shuffle_drop_allocations|shuffleDropAllocations|shuffleEntries|shuffleInvitations|shuffleSelectionResults/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('can only be lifted by the test runner function, which refuses elsewhere', () => {
    const original = process.env.VITEST;
    delete process.env.VITEST;
    try { expect(() => allowRetiredPrizeExecutionForHistoricalTests()).toThrow(/cannot be re-enabled/); } finally { process.env.VITEST = original as string; }
    expect(isPrizeExecutionRetired()).toBe(true);
  });
});
