# CL-04 MASTER-CLOSURE: evidence (TENTASHIP-OD-MASTER-01-CL)

Status: implemented, tested locally. CI verified, merged, deployed: not claimed.

## Dependency review (`pnpm audit --prod`, 2026-12-18)

Before: 16 advisories (all moderate/low): `hono` 12 (API runtime), `semver` 4 (web build-time transitive).
Change: `apps/api` hono `^4.7.0` -> `^4.13.27` (lock resolved 4.13.27); `pnpm-workspace.yaml` overrides raise `semver` 6.x to >=6.3.2 and 7.8.5 to 7.8.6.
After: 1 moderate remains (semver ReDoS via `next > styled-jsx > @babel/core`, build-time only, no request-path exposure); 0 high/critical in production dependencies. The CI gate (`--audit-level high`) is unaffected.
Evidence: API `tsc --noEmit` clean; full API unit suite 430 files / 5999 tests passed.

## Auth, session and customer authorization

- Read sweep (#902, merged) and mutating sweep (PR with this block): no unexplained 403, 401 or 5xx for verified, unverified and deletion-pending customers. Only PHONE_VERIFICATION_REQUIRED and ACCOUNT_DELETION_PENDING refuse. No defect found, no source change.

## Obsolete configuration

- CL-02 inventory (`CL02_CONTROL_INVENTORY.md`): 66 controls. Prize-era Shuffle is retired in code (409 `SHUFFLE_PRIZE_RETIRED`). Production still carries `TENTASHIP_SHUFFLE/BADGES/DROPS_ENABLED` and `NETWORK_FEED_ENABLED` set true; their reconciliation is recorded, not changed here, because changing production variables belongs to a governed deploy (CL-05).

## Open, not closable by code in this block

- `api.infini-cus.com` 525: Cloudflare DNS/TLS change; the DNS read was refused by the permission classifier.
- Runtime login creation and Hyperdrive cutover: credential and Owner action.
