import { createMiddleware } from 'hono/factory';
import type { Context } from 'hono';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';

/**
 * TPAS-B: one database connection per request for the strictly sequential, READ-ONLY work every authenticated request repeats
 * (token subject check, membership, business status, effective permissions) and for read-only GET handlers that opt in.
 *
 * Before this, `authenticate`, `resolveTenantContext` and the handler each opened their own connection, and every connection costs a
 * startup handshake. Sharing is safe only because it is limited to read-only use: a handler that runs `db.transaction(...)` or any write
 * keeps calling `createDb` (its own connection), so a transaction can never interleave with another query on a shared client.
 *
 * The scope middleware owns the connection and closes it exactly once when the request ends. Without the scope middleware (a router
 * mounted on its own, as in unit tests) every acquire opens and releases its own connection, i.e. the previous behaviour.
 */
type Scope = { lease?: Promise<{ db: Database; close: () => Promise<void> }> | undefined };
type Env = { Bindings: Bindings; Variables: { requestDbScope?: Scope } };

export const requestDbScope = createMiddleware<Env>(async (c, next) => {
  const scope: Scope = {};
  c.set('requestDbScope', scope);
  try {
    await next();
  } finally {
    if (scope.lease) {
      const lease = scope.lease;
      c.executionCtx.waitUntil(lease.then((l) => l.close(), () => undefined));
    }
  }
});

/** A read-only database handle for this request, and the matching release. Never use it for writes or transactions. */
export async function acquireReadDb(c: Context): Promise<{ db: Database; release: () => void }> {
  const scope = (c as unknown as Context<Env>).get('requestDbScope');
  if (!scope) {
    const { db, close } = await createDb((c.env as Bindings).HYPERDRIVE);
    return { db, release: () => c.executionCtx.waitUntil(close()) };
  }
  scope.lease ??= createDb((c.env as Bindings).HYPERDRIVE);
  try {
    const { db } = await scope.lease;
    return { db, release: () => undefined };
  } catch (error) {
    scope.lease = undefined; // a failed connect is not reused
    throw error;
  }
}
