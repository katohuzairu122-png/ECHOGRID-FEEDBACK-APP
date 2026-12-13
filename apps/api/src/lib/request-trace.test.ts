import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import type { Bindings } from '../config/env';
import { createRequestTrace, TRACE_HEADER, moduleFor, releaseFor } from './request-trace';

describe('GOV-ENG-07 server-owned trace correlation', () => {
  const make = (events: unknown[]) => {
    const app = new Hono<{ Bindings: Bindings }>();
    app.use('*', createRequestTrace((event) => events.push(event)));
    app.get('/api/v1/loyalty/:id', (c) => c.text('failure', 500));
    app.get('/health', (c) => c.text('ok'));
    return app;
  };
  const enabled = { GOV_ENG_TRACE_ENABLED: 'true', ENVIRONMENT: 'staging', GOV_ENG_RELEASE_SHA: 'a'.repeat(40) } as Bindings;
  it('correlates a failure using a server-generated ID and fixed module only', async () => {
    const events: unknown[] = [];
    const response = await make(events).request('/api/v1/loyalty/private-id?token=secret', { headers: { [TRACE_HEADER]: 'forged' } }, enabled);
    const id = response.headers.get(TRACE_HEADER);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(id).not.toBe('forged');
    expect(events).toEqual([{ event: 'tentaship.api.failure', traceId: id, service: 'api', module: 'loyalty', status: 500, release: 'a'.repeat(40), environment: 'staging' }]);
    expect(JSON.stringify(events)).not.toContain('private-id');
    expect(JSON.stringify(events)).not.toContain('secret');
  });
  it('does not log successes and remains off unless enabled', async () => {
    const events: unknown[] = [];
    const app = make(events);
    expect((await app.request('/health', {}, enabled)).headers.get(TRACE_HEADER)).toBeTruthy();
    expect((await app.request('/api/v1/loyalty/id', {}, { ...enabled, GOV_ENG_TRACE_ENABLED: 'false' })).headers.get(TRACE_HEADER)).toBeNull();
    expect(events).toEqual([]);
  });
  it('does not trust arbitrary paths or release strings', () => {
    expect(moduleFor('/api/v1/secret-customer')).toBe('other');
    expect(releaseFor('sensitive-value')).toBe('unknown');
  });
});
