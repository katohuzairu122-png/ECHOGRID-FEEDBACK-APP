# PCC-16 — Platform Control Console: security and release validation

Status: validation record for PCC-01 to PCC-16 as of the batch 5/6 branch. Browser acceptance has NOT been run (see "Not run").

## What the console is

Ten departments (`apps/web/src/lib/platform-console.ts`) over the existing platform API. Every workspace keeps its own server-side `requirePlatformRole` check. The overview routes (`apps/api/src/platform/department-overviews.routes.ts`, `command-centre.routes.ts`) are read-only, counts and sums only, `Cache-Control: no-store`, and never return names, contact details, content bodies, secrets or derived revenue.

## Authorization matrix (enforced by test)

`apps/api/test/integration/pcc-13-16-overviews.integration.test.ts` calls every Command Centre route as admin, support, billing, an account with no platform role, and anonymously. A second test fails if a route is registered on the overview router without a row in the matrix.

| Route | admin | support | billing | none | anonymous |
|---|---|---|---|---|---|
| summary | 200 | 200 | 200 | 403 | 401 |
| loyalty | 200 | 200 | 200 | 403 | 401 |
| commercial | 200 | 403 | 200 | 403 | 401 |
| publishing, governance, communications, access, operations, configuration | 200 | 403 | 403 | 403 | 401 |

## Security properties

- Customer privacy: the customer view stays "present, not exposed" (ACCESS_MODEL_01 D3). The overviews return counts only; tests assert no email, phone or name appears.
- Confidential complaints about platform staff are not counted anywhere (a count would reveal one exists to a complained-about administrator).
- Secrets: the configuration route lists only variables named `*_ENABLED` with the literal value `true` or `false`; a test proves a secret key, a URL and a free-text setting never appear. The operations route reports only whether alert delivery is configured, never the URL.
- Financial integrity: no revenue or forecast is derived; plan and subscription figures are counts. Payment-provider evidence tables are deliberately not read by any overview: they are reachable only through the Stripe evidence module (import-boundary test T24).
- Tenant isolation: the overviews are platform-wide by design and platform-role gated; no business-scoped data crosses a tenant boundary and no business-controlled loyalty balance is exposed. Per-business routes keep their own checks.
- Accountability: no overview mutates anything, so there is nothing to audit beyond the existing audit-log entries of the underlying workspaces. Every existing sanction and moderation action keeps its audit row.
- Controls: `TENTASHIP_BADGES_ENABLED`, `TENTASHIP_SHUFFLE_ENABLED` and `TENTASHIP_DROPS_ENABLED` are reported as configured and never changed here.

## Navigation integrity (enforced by test)

`apps/web/src/lib/platform-console-routes.test.ts` fails if any registry workspace points at a page that does not exist, or if a department has no workspace for the admin role. `platform-console.test.ts` proves the registry mirrors, and never widens, the server role checks.

## Evidence (local)

- API integration for PCC-04 to 16 on a database migrated through 0174: all passing.
- API unit `src/platform`, both API tsc projects, lint: clean.
- Web vitest (full suite): 2854 passing before the route-integrity test; web tsc and eslint clean.
- i18n: draft coverage complete for every added message; language revision records renewed for the added strings.

## Not run

- Browser acceptance (Playwright), responsive and accessibility checks of the new console pages: NOT RUN. The existing e2e harness needs a disposable API, database and web stack with seeded platform identities; none of the console overview pages has a fixture yet. This is the first item to schedule before any activation.
- Hosted CI on the batch branches: see the pull requests.
- Deployment: NOT PERFORMED. Production deployment and any control activation need the Owner's explicit instruction.

## Open Owner decisions

1. Relax or keep ACCESS_MODEL_01 D3 for the PCC-05 wishlist (directory search, memberships, referrals, rewards, complaints UI, restrict and communication actions, tamper-evident history, MFA reveal).
2. PCC-12 permission model: granular staff permissions, session management and account administration are not built.
3. PCC-14 runtime configuration: which keys may change at runtime and under which approval. Today the configuration page is read-only.
