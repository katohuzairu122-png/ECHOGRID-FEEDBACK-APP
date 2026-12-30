import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { Bindings } from '../config/env';

const m = vi.hoisted(() => ({ create: vi.fn(), close: vi.fn() }));
vi.mock('../db/client', () => ({ createDb: (...args: unknown[]) => m.create(...args) }));

import { acquireReadDb, requestDbScope } from './request-db';

function run(app: Hono<{ Bindings: Bindings }>, path = '/') {
  const waits: Promise<unknown>[] = [];
  const res = Promise.resolve(app.fetch(new Request(`https://example.test${path}`), { HYPERDRIVE: { connectionString: 'x' } } as unknown as Bindings, {
    waitUntil: (p: Promise<unknown>) => { waits.push(p); }, passThroughOnException() {}, props: {},
  }));
  return res.then(async (r: Response) => { await Promise.all(waits); return r; });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.close.mockResolvedValue(undefined);
  m.create.mockImplementation(async () => ({ db: { id: Math.random() }, close: m.close }));
});

describe('request-scoped read connection (TPAS-B)', () => {
  it('opens ONE connection for several acquires in a request and closes it once at the end', async () => {
    const app = new Hono<{ Bindings: Bindings }>();
    app.use('*', requestDbScope);
    app.get('/', async (c) => {
      const a = await acquireReadDb(c);
      a.release();
      const b = await acquireReadDb(c);
      b.release();
      return c.json({ same: a.db === b.db });
    });
    const res = await run(app);
    expect(await res.json()).toEqual({ same: true });
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(m.close).toHaveBeenCalledTimes(1);
  });

  it('opens nothing for a request that never acquires, and still closes once when the handler throws', async () => {
    const quiet = new Hono<{ Bindings: Bindings }>();
    quiet.use('*', requestDbScope);
    quiet.get('/', (c) => c.text('ok'));
    await run(quiet);
    expect(m.create).not.toHaveBeenCalled();

    const failing = new Hono<{ Bindings: Bindings }>();
    failing.use('*', requestDbScope);
    failing.get('/', async (c) => { await acquireReadDb(c); throw new Error('boom'); });
    failing.onError((_e, c) => c.text('error', 500));
    expect((await run(failing)).status).toBe(500);
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(m.close).toHaveBeenCalledTimes(1);
  });

  it('gives every request its own connection (nothing is shared across requests)', async () => {
    const app = new Hono<{ Bindings: Bindings }>();
    app.use('*', requestDbScope);
    app.get('/', async (c) => { const a = await acquireReadDb(c); a.release(); return c.text('ok'); });
    await run(app); await run(app);
    expect(m.create).toHaveBeenCalledTimes(2);
    expect(m.close).toHaveBeenCalledTimes(2);
  });

  it('without the scope middleware each acquire is its own connection, released when done (the previous behaviour)', async () => {
    const app = new Hono<{ Bindings: Bindings }>();
    app.get('/', async (c) => {
      const a = await acquireReadDb(c); a.release();
      const b = await acquireReadDb(c); b.release();
      return c.text('ok');
    });
    await run(app);
    expect(m.create).toHaveBeenCalledTimes(2);
    expect(m.close).toHaveBeenCalledTimes(2);
  });

  it('does not reuse a failed connect: the next acquire in the request tries again', async () => {
    m.create.mockRejectedValueOnce(new Error('connect failed'));
    const app = new Hono<{ Bindings: Bindings }>();
    app.use('*', requestDbScope);
    app.get('/', async (c) => {
      await acquireReadDb(c).catch(() => undefined);
      const ok = await acquireReadDb(c);
      return c.json({ ok: Boolean(ok.db) });
    });
    expect(await (await run(app)).json()).toEqual({ ok: true });
    expect(m.create).toHaveBeenCalledTimes(2);
  });
});
