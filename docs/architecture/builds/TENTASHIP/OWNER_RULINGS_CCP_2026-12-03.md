# Tentaship CCP: Owner rulings of 2026-12-03 (record, implementation map, release preparation)

Status: rulings recorded; implementation in draft PRs; **nothing merged, deployed, migrated, activated or provisioned**. Unselected decisions remain pending and are not inferred.

## 1. Rulings and where each is implemented

| Ruling | Decision | Implementation | PR |
|---|---|---|---|
| CCP-OD-01 | Starter/Growth capability allocation is the development baseline; pricing and credits preserved; numeric allowances/limits unapproved and fail closed | `communications/approved-plans.ts` (frozen, capabilities only, no limits); `entitlements/plan-baseline.test.ts` | #736 |
| CCP-OD-02 | Non-stacking by default; highest comparable benefit; explicit manager-configured stacking; dedupe, budget, reversal; no financial benefits | `loyalty/promotions/promotion-selection.ts`, `stacksWith` in the definition, service and pure evaluator; prior awards locked on re-evaluation | #735 |
| CCP-OD-03 | R2 intended object store; native Tentaship wallet first; Apple/Google adapters completed, live activation deferred | `wallet/adapter-lifecycle.ts` (native-first priority, patch/update, class, manifest; synthetic only); R2 adapter unchanged, no bucket | #738 |
| CCP-OD-04 | Deploy the cashier Worker, staging first, real-device camera acceptance, strict authorization | Plan and checklist in section 3 (no deployment) | this PR |
| CCP-OD-05 | Demand-driven paid-provider activation; separate approval of cost, credentials, limits, live activation | `integrations-centre/activation-approval.ts` (nothing approved) | #737 |
| CCP-OD-06 | Prepare staging release of 0110-0132; read-only preflight, restore readiness, disposable rehearsal; no shared migration | `tools/staging-release-preflight.mjs` and section 2 | this PR |
| CCP-OD-07 | Minimum cell size 5 internal, 10 cross-business research, 20 public; complementary suppression and inference protection | `analytics-aggregate/privacy-policy.ts`, dominance protection in `privacy-aggregate.ts` | #734 |

PR links: [#734](https://github.com/katohuzairu122-png/ECHOGRID-FEEDBACK-APP/pull/734), [#735](https://github.com/katohuzairu122-png/ECHOGRID-FEEDBACK-APP/pull/735), [#736](https://github.com/katohuzairu122-png/ECHOGRID-FEEDBACK-APP/pull/736), [#737](https://github.com/katohuzairu122-png/ECHOGRID-FEEDBACK-APP/pull/737), [#738](https://github.com/katohuzairu122-png/ECHOGRID-FEEDBACK-APP/pull/738).

Assumptions the Owner should confirm: the exact Starter/Growth capability split (derived from the existing gated-feature catalogue because the referenced proposal table was not in the repository); the 80% single-contributor dominance limit (OD-07 approved "inference protection" without a number).

## 2. CCP-OD-06 staging release preparation (migrations 0110-0132)

Executed read-only or on a disposable local database only.

- **Journal reconciliation**: `node tools/staging-release-preflight.mjs` on main: 133 migrations, head `0132_integration_connection_events`, indexes sequential, tags unique, every file present. RECONCILED.
- **Disposable rehearsal**: `node tools/staging-release-preflight.mjs --rehearse <local ADMIN_URL>` created a throwaway database, applied all 133 migrations in order (216 base tables) and dropped it. PASS. The tool refuses any non-local host, so a shared database cannot be touched by it.
- **Rollback evidence gap (genuine finding)**: rollback evidence files exist for 0122-0132 and 0094-0109 but **not for 0110-0121** (the B2B and related migrations; 0110-0121 total about 990 lines of DDL). The earlier runbook statement that every migration has rollback evidence is therefore wrong for this range. Recovery for those twelve relies on the restore point. Before a staging apply the Owner either has the evidence authored (separate block, each file needs review against its migration) or accepts snapshot-only recovery for that range.
- **Restore readiness (read-only Neon listing, project `echo-grid-staging`, branch `production` is the staging default branch)**: 19 manual snapshots; the newest is `pre-0109-staging-2026-11-28` (before 0109) and none is newer than the current staging head. Earlier restore drills restored successfully from snapshots (`restore-drill-*` branches, status restored). History retention on the project is 24 hours. A **fresh snapshot immediately before the apply is mandatory** and is part of the separate environment-named instruction; none was created now (it is a write on shared infrastructure).
- **Not done, needs the Owner's environment-named instruction**: the snapshot, the migration apply, runtime-role provisioning, deployment, smoke test. Production is not authorised.

## 3. CCP-OD-04 cashier Worker: staging-first release plan (not authorised to deploy)

Direction: deploy, do not abandon. This section is a plan only.

1. **Staging environment**: create the staging cashier host and Worker from the same OpenNext artifact (`[env.cashier]` pattern in `apps/web/wrangler.toml`; a staging variant needs its own vars and domain, an Owner/Cloudflare step). Set `CLIENT_ATTRIBUTION_SECRET` on API, web and cashier Workers (names verified, values never printed).
2. **Prerequisites**: staging migrations at head (section 2), cashier accounts provisioned for one staging business, `cashier:manage` granted per the reviewed script.
3. **Authorization gate (must pass before any device test)**: the cashier token may call only the nine routes in `middleware/cashier-scope.ts`; everything else (including every CRM, promotion, integration, communication, analytics, entitlement and platform route added in this programme) is refused with `CASHIER_ROUTE_DENIED`. Evidence: `cashier-scope.test.ts` (exact allow-list, wrong methods, near-miss paths, deny-all over every registered route); re-run on the exact release SHA.
4. **Real-device camera acceptance** on staging, at least one Android phone (Chrome), one iPhone (Safari) and one low-end device, with the evidence recorded per row (device, OS, browser, build SHA, tester, pass/fail, screenshot):

| # | Scenario | Pass condition |
|---|---|---|
| 1 | First camera permission prompt on the cashier host | Prompt shown once; scan view opens |
| 2 | Permission denied, then granted in settings | Clear message; recovers without reload loop |
| 3 | Scan a valid customer QR in bright, dim and glare light | Customer resolves in under 3 seconds, no wrong account |
| 4 | Scan an expired, tampered, other-business and replayed QR | Each refused with the right message; nothing recorded |
| 5 | Record a purchase and a redemption end to end | Exactly one record each; double tap does not duplicate |
| 6 | Airplane mode mid-scan and mid-submit | Safe failure, no duplicate on retry (idempotency) |
| 7 | App backgrounded and resumed; camera released when leaving | Camera light off after leaving; session still valid |
| 8 | Sign out, revoked cashier, removed branch | Next request refused; camera stops |
| 9 | Orientation change and low battery mode | Scan view stays usable |
| 10 | Cashier navigates to any management URL | Refused or absent; only Serve Customers, Redeem and utilities |

5. **Go/no-go**: all rows pass on both platforms and the authorization evidence is green on the release SHA. Production follows only on a separate Owner instruction, one gate at a time (`docs/CASHIER-PRODUCTION-RELEASE.md`).

## 4. Remaining genuine Owner decisions

- Confirm or amend the Starter/Growth capability split and the 80% dominance limit.
- Numeric message allowances and feature limits (after cost analysis); Free/Business/Enterprise capability mapping.
- Any per-provider approval of cost, credentials, usage limits and live activation (OD-05 record), including Apple/Google Wallet and the live R2 bucket.
- Rollback evidence for 0110-0121: AUTHORED AND VERIFIED in Phase II (OD-15), see OWNER_RULINGS_CCP_PHASE2_2026-12-03.md.
- The environment-named instructions for the staging snapshot, migration, deployment and cashier Worker (staging cashier domain and secrets).
- Decisions not listed in the 2026-12-03 ruling remain pending as before.
