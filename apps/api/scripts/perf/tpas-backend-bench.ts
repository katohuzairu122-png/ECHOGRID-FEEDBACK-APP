/**
 * TPAS-B backend benchmark (reproducible, disposable local database only).
 *
 * Drives the REAL Hono routers and middleware in-process (the same harness pattern as test/integration) against a local PostgreSQL
 * database, through a TCP proxy that (a) counts connections and statements per request and (b) can inject a fixed one-way delay so
 * database distance is visible. It measures round trips, which is what the optimisation changes; the simulated milliseconds are
 * INDICATIVE only and are never a production or staging measurement.
 *
 *   DATABASE_URL=postgresql://user:pw@127.0.0.1:5432/disposable \
 *   BENCH_DELAY_MS=3 BENCH_RUNS=30 npx tsx apps/api/scripts/perf/tpas-backend-bench.ts
 *
 * Refuses any non-local database. Creates synthetic rows (user, business, roles) with a unique tag; no personal data.
 */
import { createServer, connect, type Socket } from 'node:net';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { Hono } from 'hono';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { requestDbScope } from '../../src/middleware/request-db';
import { auditTrail } from '../../src/middleware/audit';
import { cashierScopeGuard } from '../../src/middleware/cashier-scope';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { signAccessToken } from '../../src/auth/jwt';
import { businessRoutes } from '../../src/businesses/business.routes';
import { loyaltyRoutes } from '../../src/loyalty/loyalty.routes';
import { branchRoutes } from '../../src/branches/branch.routes';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL (a disposable local database) is required.');
const target = new URL(databaseUrl);
if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) throw new Error('Refusing a non-local database.');
const DELAY = Number(process.env.BENCH_DELAY_MS ?? 0);
const RUNS = Number(process.env.BENCH_RUNS ?? 30);
const secret = 'tpas-bench-secret-not-for-use';

// ---- counting / delaying proxy -------------------------------------------------------------------------------------------------
const stats = { connections: 0, statements: 0 };
const proxy = createServer((client) => {
  stats.connections++;
  const upstream = connect({ host: target.hostname, port: Number(target.port || 5432) });
  const pipe = (from: Socket, to: Socket, count: boolean) => {
    let started = false;
    let buf = Buffer.alloc(0);
    from.on('data', (chunk) => {
      if (count) {
        buf = Buffer.concat([buf, chunk]);
        for (;;) {
          if (!started) { if (buf.length < 4) break; const len = buf.readInt32BE(0); if (buf.length < len) break; buf = buf.subarray(len); started = true; continue; }
          if (buf.length < 5) break;
          const len = buf.readInt32BE(1);
          if (buf.length < len + 1) break;
          const type = String.fromCharCode(buf[0]!);
          if (type === 'Q' || type === 'S') stats.statements++; // simple query, or Sync (one per extended-protocol statement)
          buf = buf.subarray(len + 1);
        }
      }
      if (DELAY > 0) setTimeout(() => to.write(chunk), DELAY); else to.write(chunk);
    });
    from.on('end', () => to.end());
    from.on('error', () => to.destroy());
  };
  pipe(client, upstream, true);
  pipe(upstream, client, false);
});

type Env = { Bindings: Bindings };
const app = new Hono<Env>();
app.use('/api/v1/*', ...(process.env.BENCH_NO_SCOPE ? [] : [requestDbScope]), auditTrail, cashierScopeGuard);
app.route('/api/v1/businesses', businessRoutes);
app.route('/api/v1/loyalty', loyaltyRoutes);
app.route('/api/v1/branches', branchRoutes);
app.onError(errorHandler);

const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))]!;

async function main() {
  const seedClient = new Client({ connectionString: databaseUrl });
  await seedClient.connect();
  const repos = createRepositories(buildDb(seedClient));
  const tag = randomUUID().slice(0, 8);
  const owner = await repos.users.create({ email: `tpas-bench-${tag}@example.test`, fullName: 'Bench Owner', passwordHash: 'fixture', status: 'active', emailVerifiedAt: new Date() });
  const business = await repos.businesses.create({ name: `Bench ${tag}`, slug: `bench-${tag}`, createdBy: owner.id });
  const roles = await new RoleProvisioningService(repos).seedDefaultRoles(business.id, owner.id);
  await repos.userBusinessRoles.grant({ businessId: business.id, userId: owner.id, roleId: roles.Owner, branchId: null, createdBy: owner.id });
  await repos.branches.create({ businessId: business.id, name: 'Main', slug: `bench-main-${tag}` });
  const token = await signAccessToken(owner.id, secret);
  await seedClient.end();

  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  const port = (proxy.address() as { port: number }).port;
  const proxied = `postgresql://${target.username}:${target.password}@127.0.0.1:${port}/${target.pathname.slice(1)}`;
  const call = async (path: string) => {
    const pending: Promise<unknown>[] = [];
    const env = { HYPERDRIVE: { connectionString: proxied }, JWT_ACCESS_SECRET: secret, API_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
    const started = performance.now();
    const res = await app.request(`/api/v1${path}`, { headers: { Authorization: `Bearer ${token}`, 'X-Business-Id': business.id } }, env, {
      waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {},
    });
    const body = await res.text(); // the response is complete here
    const ms = performance.now() - started;
    await Promise.all(pending);
    return { status: res.status, ms, bytes: body.length };
  };

  const routes = ['/businesses', '/businesses/me', '/loyalty/programmes', '/loyalty/rewards', '/loyalty/accounts?limit=20', '/branches'];
  const rows: Record<string, unknown>[] = [];
  for (const route of routes) {
    await call(route); // warm
    const ms: number[] = []; let conns = 0, stmts = 0, status = 0, bytes = 0;
    for (let i = 0; i < RUNS; i++) {
      stats.connections = 0; stats.statements = 0;
      const r = await call(route);
      ms.push(r.ms); conns += stats.connections; stmts += stats.statements; status = r.status; bytes = r.bytes;
    }
    rows.push({ route, status, connsPerReq: +(conns / RUNS).toFixed(2), stmtsPerReq: +(stmts / RUNS).toFixed(2), p50ms: +pct(ms, 50).toFixed(1), p95ms: +pct(ms, 95).toFixed(1), bytes });
  }
  console.log(JSON.stringify({ delayMsOneWay: DELAY, runs: RUNS, note: 'local disposable DB via delay proxy; indicative, not a staging/production measurement', rows }, null, 2));
  proxy.close();
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
