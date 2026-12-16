import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { errorHandler } from '../lib/error-handler';
import { isShuffleDiscoveryEnabled, shuffleDiscoveryGate } from './discovery-flag';

describe('TSH-D02 discovery control', () => {
  it('only the exact string "true" enables it', () => {
    for (const v of [undefined, '', 'false', 'TRUE', 'True', '1', ' true', 'true ', 'yes']) expect(isShuffleDiscoveryEnabled({ TENTASHIP_SHUFFLE_DISCOVERY_ENABLED: v }), String(v)).toBe(false);
    expect(isShuffleDiscoveryEnabled({ TENTASHIP_SHUFFLE_DISCOVERY_ENABLED: 'true' })).toBe(true);
  });
  it('the legacy prize control never enables discovery', () => {
    expect(isShuffleDiscoveryEnabled({ TENTASHIP_SHUFFLE_ENABLED: 'true' } as never)).toBe(false);
  });
  it('the gate answers a generic 404 unless enabled', async () => {
    const app = new Hono<{ Bindings: { TENTASHIP_SHUFFLE_DISCOVERY_ENABLED?: string } }>();
    app.use('*', shuffleDiscoveryGate as never); app.get('/x', (c) => c.json({ ok: 1 })); app.onError(errorHandler as never);
    expect((await app.request('/x', {}, {})).status).toBe(404);
    expect((await app.request('/x', {}, { TENTASHIP_SHUFFLE_DISCOVERY_ENABLED: 'true' })).status).toBe(200);
  });
});
