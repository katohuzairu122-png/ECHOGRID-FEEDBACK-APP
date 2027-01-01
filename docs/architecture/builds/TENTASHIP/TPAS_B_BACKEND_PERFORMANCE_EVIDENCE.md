# TPAS-B — backend latency, API and database performance: evidence

**Owner issue:** [#1090](https://github.com/katohuzairu122-png/ECHOGRID-FEEDBACK-APP/issues/1090). **Branch:** `claude/tpas-backend-r01` (baseline `2589466099b4ae8281318786e6a871cebe8befe6`). **Scope:** API, Workers, Hyperdrive client usage, PostgreSQL access. No frontend, navigation, branding, footer, translation or shell file is touched.

## Status per block

| Block | Status |
|---|---|
| Stage A: reproducible baseline (local disposable database, real routers and middleware) | DONE, numbers below |
| Stage A: authenticated staging end-to-end p50/p95 | **BLOCKED**: no approved synthetic staging identity and shared-database mutation is forbidden; safe commands below |
| Stage A: Neon region placement, query plans on staging data | **BLOCKED**: needs staging access beyond read-only project metadata; not guessed |
| Stage B-1: one read-only connection per request for `authenticate` and `resolveTenantContext` | IMPLEMENTED, tested |
| Stage B-2: tenant access (membership, business status, branch scope, permissions) in one round trip | IMPLEMENTED, equivalence tested on real PostgreSQL |
| Stage B-3: opted-in read-only GET handlers reuse that connection | IMPLEMENTED for 5 routes |
| New indexes / migrations | NONE proposed (no evidence they are needed; see findings) |
| Caching | NONE added (permissions, MFA and balances must not be cached; no safe candidate was proven) |

## Findings (proven vs hypothesis)

**Proven by the harness (round trips counted at the wire):** every authenticated tenant request opened three separate PostgreSQL connections (`authenticate`, `resolveTenantContext`, the handler) and issued four sequential reads in `resolveTenantContext` (membership, business status, branch, effective permissions) plus one in `authenticate`. A connection costs a startup handshake; the reads were sequential round trips. Together that is 5 of the 7 statements and all 3 connections of `GET /loyalty/programmes`.

**Not a finding:** the harness does not support "Cloudflare is slow"; nothing about the Workers platform is assumed.

**Hypotheses, not proven (no staging access):** Neon region versus Worker placement; Hyperdrive query caching (disabled for correctness, see `wrangler.toml`); cold Worker start (the first request to staging measured ~600 ms server wait, later ones ~50 ms: see below). The web side requests `/businesses` and `/businesses/me` on every page (frontend, ChatGPT's area): a contract proposal is posted on the issue.

## Method (reproducible)

`apps/api/scripts/perf/tpas-backend-bench.ts` runs the real Hono routers and middleware in-process against a disposable LOCAL PostgreSQL through a TCP proxy that counts connections and statements (Sync/Query messages) and can add a fixed one-way delay. It refuses a non-local database and creates only synthetic rows.

```bash
DATABASE_URL=postgresql://user:pw@127.0.0.1:5432/disposable BENCH_DELAY_MS=3 BENCH_RUNS=30 npx tsx apps/api/scripts/perf/tpas-backend-bench.ts
BENCH_NO_SCOPE=1 ...   # same harness without the shared connection scope (the previous connection pattern)
```

Connections and statements per request are exact. The milliseconds are INDICATIVE (local database, simulated delay): they show how the saved round trips scale with distance, they are not staging or production measurements.

## Results (before → after)

**Simulated one-way database delay 0 ms (no added delay), 30 timed runs per route after 1 warm-up**

| Route | Connections/request | Statements/request | p50 ms | p95 ms | Response bytes |
|---|---|---|---|---|---|
| `/businesses` | 2 → 1 | 3 → 3 | 29.4 → 16.7 | 34 → 29.6 | 502 → 502 (status 200 → 200) |
| `/businesses/me` | 2 → 1 | 4 → 2 | 30.3 → 16 | 35.2 → 18.8 | 784 → 784 (status 200 → 200) |
| `/loyalty/programmes` | 3 → 1 | 7 → 5 | 44 → 17.9 | 50.8 → 21.7 | 397 → 397 (status 200 → 200) |
| `/loyalty/rewards` | 3 → 1 | 5 → 3 | 39.5 → 16.2 | 47.3 → 18.9 | 26 → 26 (status 200 → 200) |
| `/loyalty/accounts?limit=20` | 3 → 1 | 5 → 3 | 42.8 → 19.5 | 50.2 → 41 | 26 → 26 (status 200 → 200) |
| `/branches` | 3 → 1 | 5 → 3 | 43 → 18.4 | 50.1 → 23.8 | 508 → 508 (status 200 → 200) |

**Simulated one-way database delay 3 ms (about 6 ms round trip), 30 timed runs per route after 1 warm-up**

| Route | Connections/request | Statements/request | p50 ms | p95 ms | Response bytes |
|---|---|---|---|---|---|
| `/businesses` | 2 → 1 | 3 → 3 | 91.7 → 57.5 | 99.1 → 67.6 | 502 → 502 (status 200 → 200) |
| `/businesses/me` | 2 → 1 | 4 → 2 | 98.6 → 50 | 104.6 → 54.6 | 784 → 784 (status 200 → 200) |
| `/loyalty/programmes` | 3 → 1 | 7 → 5 | 153.3 → 71.9 | 164 → 82.4 | 397 → 397 (status 200 → 200) |
| `/loyalty/rewards` | 3 → 1 | 5 → 3 | 135.3 → 55.8 | 144.3 → 59.7 | 26 → 26 (status 200 → 200) |
| `/loyalty/accounts?limit=20` | 3 → 1 | 5 → 3 | 135.9 → 56.9 | 143.1 → 62.2 | 26 → 26 (status 200 → 200) |
| `/branches` | 3 → 1 | 5 → 3 | 139.5 → 55.4 | 143.6 → 59.5 | 508 → 508 (status 200 → 200) |

## Staging public probe (unauthenticated, from the build environment, 20 requests, no personal data)

`GET /health`: first request 607 ms server wait (cold), p50 48 ms, p95 607 ms (the p95 is the cold start). `GET /api/v1/businesses` without a token (401, includes the security audit write): p50 104 ms, p95 192 ms. These contain no authenticated database work and are from one location only.

## Safe commands for the BLOCKED staging measurement

With an Owner-approved synthetic staging identity (never a customer account), record per route and 5+ repetitions cold and warm: `curl -s -o /dev/null -w "%{time_connect} %{time_appconnect} %{time_starttransfer} %{time_total}\n" -H "Authorization: Bearer $SYNTHETIC_TOKEN" -H "X-Business-Id: $SYNTHETIC_BUSINESS" https://<staging-api>/api/v1/loyalty/programmes`; keep the token in a shell variable only. Compare `wrangler tail` timings and Neon `pg_stat_statements` for statement counts. Do not run load tests on production.

## What changed and why it is safe

- `middleware/request-db.ts` (`requestDbScope`, `acquireReadDb`): one connection per request, opened lazily, closed once at the end, never shared across requests. Used ONLY by the strictly sequential read-only middleware and by GET handlers that opt in. Every write and every transaction keeps `createDb` (its own connection), so a transaction can never interleave with another query on a shared client.
- `repositories/tenant-access.repository.ts`: one statement returning exactly what the four reference reads return (predicates identical, all tenant-scoped); the middleware evaluates the results in the ORIGINAL order, so each refusal happens at the same step with the same error and a non-member still learns nothing about business status. The reference repository methods remain.
- Not changed: authentication, the live user-status check on every request, cashier-session revocation, rate limits, audit, idempotency, MFA, any balance or financial path.

## Tests

- API unit suite: 475 files / 6318 tests pass (`npx vitest run`), plus `tsc --noEmit -p tsconfig.test.json` and `eslint`.
- Real PostgreSQL: `test/integration/tenant-access.integration.test.ts` (4 tests): the combined read equals the four reference reads for owner, branch-scoped member, non-member, member of another business, removed grant, suspended business, unknown business and a foreign-tenant branch; and the real middleware chain with the shared connection returns the right permission set or the right refusal for each, with nothing leaking between requests.
- Existing real-HTTP integration suites that exercise the tenant middleware pass (51 tests across permission resolution, team, billing, cashier branches, orphan settlement, operational inbox, business profile).
- Middleware unit tests that asserted "the permission read is not made after a refusal" now assert the refusal outcomes instead, because the reads are deliberately one round trip; the outcome contracts (same status, same error code, no status leak to a non-member) are unchanged. Their fakes are adapted through `middleware/tenant-access-test-adapter.ts` (test support only).

## Remaining uncertainty and follow-ups

- Staging/production gains depend on Worker-to-Hyperdrive and Hyperdrive-to-Neon distance; the round trips removed are certain, the milliseconds are not.
- Not done, with reasons: more GET handlers can opt in with `acquireReadDb` after a read-only review; `GET /loyalty/programmes` still runs `list` and `setupState` as separate reads; no new index (the hot reads are primary-key or tenant-prefixed).

## Round 2 (TPAS-B R02, Owner-approved leftovers)

- Eight more business-wide loyalty GETs opt into the shared read connection after a read-only review of each handler and service: `/loyalty/accounts/:id`, `/accounts/:id/transactions`, `/tiers`, `/rewards/:id/dashboard`, `/programmes/:id`, `/programmes/:id/history`, `/purchases`, `/purchases/:purchaseEventId`. Left on their own connection on purpose: `/settings` (creates defaults on first read), `/starter/draft` (opens a draft), `/transitions`, `/kiosk-checkins`, `/accounts/:id/entitlements`, `/accounts/:id/workspace`, `/redemptions/:code`. Authorization, permission keys and response shapes are unchanged.
- `GET /loyalty/programmes` now derives the "any programme?" answer from the list it already read (`setupStateGiven`), removing one statement when no setup row exists. A shared connection serialises queries, so the earlier parallel read gained nothing. Local bench (disposable DB, 3 ms one-way delay): statements 5 to 4, p50 about 72 ms to about 60 ms (indicative only, not a staging measurement).
- Tests: API unit suite 475 files / 6322 tests pass; real-PostgreSQL programme, tenant-access and loyalty security-review suites pass (25 tests), including equality of `setupStateGiven` with `setupState`.

