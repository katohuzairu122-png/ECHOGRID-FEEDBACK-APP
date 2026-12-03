# CONT-09 — Cashier scan and kiosk integration: reconciliation and design for Owner decision

Status: DESIGN ONLY. No code, migration or configuration is changed by this document. Nothing is deployed or activated.
Date: 2026-12-02. Scope rules in force: no weakening of session revocation or customer authentication; no change to cashier host isolation; QR scans are never purchases; no deployment, shared-database migration or activation without the Owner's instruction.

## 1. Reconciliation (verified in the repository on main)

| Item | Where | State |
|---|---|---|
| Scan state machine (CCP-12): scan identifies only; amount and explicit confirm with a request key are required; double-scan dedupe (5 s); 5-minute flow TTL | `apps/api/src/cashier-scan/scan-flow.ts` (pure, tested, purity-guarded) | Implemented as a pure reducer. **Not referenced by any route or screen.** |
| Kiosk interaction state machine (CCP-13): one customer at a time, 30 s privacy window, check-in request only (never a purchase), opaque display reference only | `apps/api/src/kiosk/kiosk-flow.ts` (pure, tested, purity-guarded) | Implemented as a pure reducer. **Not referenced by any route or screen.** |
| Counter purchase path | `POST /loyalty/accounts/:id/purchase` (`loyalty:serve`), `loyalty.recordPurchase` | Already enforces the scan rule in the live system: a purchase needs an explicit amount and an `idempotencyKey`; lookup and resolve routes (`/actions/resolve-customer`, `/actions/lookup-customer`) credit nothing. Idempotent replay and branch/session binding are covered by existing integration tests (`loyalty-lifecycle-acceptance`, `cashier-branch-switch`). |
| Cashier session lifecycle | `cashier-sessions` routes (list, revoke one, revoke all), `assertCashierSessionBound` (exclusive/shared lock ordering between a branch switch and a mutation) | Exists and is security-reviewed. Not modified. |
| Dedicated cashier Worker/host isolation | cashier Worker deploy | Owner decision outstanding (deploy-or-skip). Not modified. |
| Kiosk device identity, registration, revocation, replay protection | none | **Does not exist.** |

Conclusion: the counter rule (a scan is never a purchase) is already enforced by the real endpoints, so wiring the CCP-12 reducer into the live counter would duplicate guarantees and touch the production cashier path for no safety gain. The genuine missing capability is a **kiosk terminal identity**, which is new authentication surface and is therefore not built without an approved design.

## 2. What a kiosk needs that does not exist

A kiosk is a shared, unattended, public screen. To submit a check-in it must be an authenticated principal that is *not* a person and *not* a cashier session. That requires:

1. Registration by an authorised owner/manager, bound to exactly one business and branch.
2. A device credential that is secret, stored only as a hash, shown once, and rotatable.
3. Immediate revocation (single terminal and all terminals of a business) that takes effect on the next request.
4. Replay protection for check-in submissions (per-request key, short expiry, one use).
5. A hard capability boundary: the terminal may only call the check-in route; it can never reach purchase, redemption, reward, customer-lookup-by-identifier or any management route.
6. Rate limits per terminal and per customer reference, an audit trail, and tenant isolation.

## 3. Options

| Option | Summary | Pros | Cons |
|---|---|---|---|
| A (recommended) | A new `kiosk_terminals` table and a dedicated route group `/kiosk/*` behind its own flag `KIOSK_ENABLED` (default off). Terminal credential = random token, hashed at rest, scope fixed to `kiosk:checkin`. Terminal auth is a separate middleware that cannot yield a user, cashier or customer principal. Revocation = `revoked_at` checked on every request. Check-in requests carry a single-use nonce recorded in an append-only table. | Smallest blast radius; does not touch cashier sessions, customer authentication or cashier host isolation; revocation is immediate; auditable. | Needs one migration (applied nowhere until the Owner says so) and a security review of the new middleware. |
| B | Reuse the cashier session machinery for kiosks (a cashier-like account per kiosk). | No new table. | Conflates a public unattended device with a human session; weakens the cashier boundary and its allow-list; rejected under the standing restrictions. |
| C | Do not build kiosks; keep the check-in on the customer app and cashier QR only. | Zero new attack surface. | Leaves CCP-13 as an unused reducer. |

Recommendation: **Option A**, delivered in three separately authorised blocks: (1) terminal table, hashing, registration and revocation (no customer data path), (2) the check-in route with nonce replay protection and the capability boundary tests, (3) the owner screen for registering and revoking terminals and the kiosk screen that drives `reduceKiosk`.

## 4. Owner decisions needed

1. Approve Option A (or choose B/C).
2. Is a kiosk check-in allowed to award anything, or only to record a visit? (The reducer can request a check-in but never a purchase; the recommended default is visit-record only, no award.)
3. Who may register and revoke terminals (recommended: `cashier:manage` holders, i.e. Owner and Admin by default).
4. Terminal credential lifetime and rotation interval (recommended: no expiry, but rotation on demand and automatic revocation when the branch is closed).
5. Confirm that the cashier Worker deploy-or-skip decision stays separate and does not block this work.

## 5. Security requirements the build must satisfy (acceptance list)

- Terminal credentials are never logged, never returned after creation, stored as a keyed hash; a database test proves no plaintext column exists.
- A terminal credential cannot authenticate any route outside `/kiosk/*` (matrix test over every mounted route, the same method as the existing authorization-matrix guardrail).
- A revoked terminal is refused on the next request; a replayed nonce is refused; both proven by integration tests.
- Cross-tenant and cross-branch use is refused; a terminal never reads customer contact details or balances (only an opaque display reference).
- The kiosk flag is separate from every other control, defaults off and fails closed with a generic 404 before authentication.
- No change to `cashier-sessions`, `assertCashierSessionBound`, customer authentication or the cashier host.

## 6. Status

CONT-09: reconciliation and design complete (documentation). Implementation: NOT STARTED, awaiting Owner decision 1. No migration is proposed until then (the next free number after the open PRs is expected to be 0127 once #702 merges).
