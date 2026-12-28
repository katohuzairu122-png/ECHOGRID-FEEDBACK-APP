# D12-PRODUCTION-READINESS-R01: production release preparation (no deployment, no activation)

Status words are strict: nothing here is merged, deployed or activated. Production keeps every gate closed.

## 1. Production deployment difference

Deployed production commit: `965849d2` (deploy-production run 51935770622, 2026-12-26). Candidate: main `4e461b89`. 122 commits, 203 files, 24 first-parent merges (PR 1056 to 1082). Dependencies (`package.json`, lockfile) are unchanged.

| Area | Change | Reachable right after deploy with transitions closed? |
|---|---|---|
| Schema | Migrations 0209 to 0215 are ALREADY applied to production (ledger 216, 2026-12-28). The new code needs them; the old code ignores them. 0216 (this block) is a file only. | n/a |
| Guided UX | Two-step sign-up, guided feedback-form and loyalty set-up, unfinished-task reminders (`/guided/*`, tables 0209 to 0211), shared guided-flow components. | YES: customer- and merchant-facing UI and `/guided` routes are live on deploy. No control gates them. |
| Starter Loyalty (D12) | `POST /loyalty/starter`, `/dashboard/loyalty/starter`, drafts table (0212), business colours (0213). Merchant funds 100% of rewards; activation stays Owner-only with the verbatim cost acceptance. | YES (route and page). Creates inactive drafts; activation needs the Owner and the acceptance. |
| Family runtimes | Referral, Cashback, Subscription, Coalition (`/loyalty-families`, `-referrals`, `-cashback`, `-memberships`, `-coalitions`). | NO: each is a generic 404 unless its own `*_LOYALTY_ENABLED` is exactly `true`; none is declared in `wrangler.toml`. |
| Transition runtime | `/loyalty/programmes/:id/transition(/preview,/mfa)`, `/loyalty/transitions`. | Reads and writes are dark behind `LOYALTY_TRANSITIONS_ENABLED` (not declared for production). While closed, plain activation behaves as before. |
| Staff second factor | `/staff-mfa/status`, `/staff-mfa/totp/enrol`, `/totp/activate` (0215). | YES: ANY signed-in staff user can enrol an authenticator once the Worker has `MFA_ENCRYPTION_KEY`; without the key every route answers 503 `MFA_UNAVAILABLE` (fail closed). Nothing in production uses the factor while transitions are closed. |
| Modified existing behaviour | `loyalty-reward.service` (optional inactive initial status for internal callers), `program.service` (transition and the activation guard), `business-appearance` (colours), `feedback-form.routes` (own draft routes), `card-design`, `config-registry`, `customer-data-inventory` (privacy inventory entries). | YES, backward compatible by construction (new optional parameters, new columns with defaults). |
| Authentication / authorization | New: TOTP step-up and one-time action proofs (user, business, action, digest bound; 120 s; consumed once). No existing role or permission is changed. Owner-only transition authority is re-resolved in the database. | Only the enrolment routes are reachable. |
| Customer-facing | Sign-up flow steps, guided prompts, locale-registry additions (8 message files, +644 lines, governed locale release rules unchanged). | YES. |
| Financial / merchant liability | Transitions never convert or re-price balances; the family runtimes move no money (cashback is non-withdrawable store credit, subscriptions use a synthetic adapter, coalition settlement has no code path). Merchant funds 100% of rewards; Starter cost acceptance is verbatim. | No new liability is reachable while the family and transition controls are closed. |
| Feature flags | `LOYALTY_TRANSITIONS_ENABLED`, `REFERRAL_`, `CASHBACK_`, `SUBSCRIPTION_`, `COALITION_LOYALTY_ENABLED`: all default closed; only the transition control is declared (`true`) and ONLY under `[env.staging.vars]`. Badge/Shuffle/Drops controls unchanged and closed. | n/a |
| Secrets / variables | NEW secret `MFA_ENCRYPTION_KEY` (>= 16 characters; see the runbook). No new non-secret variable. | Absent in production today. |
| External integrations | None added (Resend is used for the recovery notices, already integrated). | n/a |
| Rollback risk | Code rollback is safe (the old release ignores the new tables; 0214 only dropped an unused empty table). Data rollback is the snapshot below; a restore also discards every write made after the snapshot. | n/a |

Anything reachable immediately after `deploy-production` with every loyalty control closed: guided sign-up and set-up flows, the Starter set-up page and API (drafts only), the unfinished-task panel, business colours, and staff authenticator enrolment (only once the key exists). Review these as customer- and merchant-visible UI changes before the deploy.

## 2. Recovery assessment

Snapshot `snap-icy-night-at1g8y2a` (2026-12-28T17:20:38Z, lsn 0/13F2EC98, branch `production`).
Restore test (non-destructive): restored into the NEW branch `br-shy-firefly-atibtt0k` (`finalize` false; live production untouched). Read-only checks on the restored branch: ledger 209 rows, no 0215 tables, 7 users, 3 businesses, 3 active programmes, 1890 audit rows. Live production at the same time: ledger 216, 7 users, 3 businesses, 1890 audit rows. The restored branch equals the pre-migration state exactly. The test branch is left for the Owner to delete (destructive branch removal is not done autonomously).

Recovery steps (Owner decision, never automatic): 1) stop writes (deploy a maintenance state or freeze the Worker); 2) restore the snapshot into a NEW branch and verify it as above; 3) only then, and only on the Owner's explicit instruction, finalize the restore over `production`; 4) redeploy the previous release (`965849d2`); 5) re-verify the ledger (209) and counts. Writes made after the snapshot are lost by a restore; take a fresh snapshot immediately before any further production migration.

## 3. Recommended deployment sequence (every step needs the Owner)

1. Review and merge the authenticator recovery PR; apply migration 0216 to staging, then production, via the governed workflows (snapshot first).
2. `provision-runtime-role` for `staff_mfa_recovery_requests` (the grants are in the manifest).
3. The Owner sets the production-only `MFA_ENCRYPTION_KEY` (runbook), with no `--env`.
4. Merge the narrow production-configuration PR (it enables nothing).
5. `deploy-production` at the reviewed commit (`DEPLOY_PRODUCTION_RELEASE`), then verify with previews only.
6. Separately, and only on the Owner's explicit instruction, declare `LOYALTY_TRANSITIONS_ENABLED = "true"` in the top-level `[vars]`, deploy, and enrol the Owner's authenticator first.

## 4. Open blockers

- Owner decisions: key creation, 0216 apply, deploy, activation.
- Manager and Cashier role checks on staging, and non-zero balance preservation on staging, are still covered by local tests only (invitation email never delivered; a customer needs an SMS OTP).
- The recovery has no web interface yet (API only; the email carries the one-time code as text).
- The transition proof lifetime is 120 seconds (the directive said five minutes); change only on instruction.

## 5. Production `MFA_ENCRYPTION_KEY` (Owner-registered, 2026-12-28)

Owner report: a production-specific key, distinct from staging's, was generated and registered by the Owner on Worker `echo-grid-feedback-api` (top-level production, personal account `cf205213947e3617297373060fe4c15f`); the secret-bearing version is `779c32bc-061d-4c3d-8dae-8b4ea7d0e8e1`; registration succeeded. Claude did not create, see or handle the value. This is the Owner's report: the connector available to Claude could not read the Worker's secret list (permission refused), so the secret's presence is NOT independently verified here, and active runtime verification is PENDING.

Does the future approved deployment preserve it? Reviewed, not executed:
- `deploy-production.yml` runs `wrangler-action` with plain `command: deploy`. It has no `--keep-vars`, no secrets file, no `secret delete`/`secret bulk` step. `wrangler deploy` uploads code and the declared `[vars]`; it does not touch dashboard- or `secret put`-managed secrets.
- `wrangler.toml` has no `MFA_ENCRYPTION_KEY` entry (not in `[vars]`, not in `[secrets] required`), so nothing in the repository can overwrite or clear it. It is deliberately optional: with it absent the runtime fails closed (503 `MFA_UNAVAILABLE`), so it must NOT be added to `required` without the Owner's decision (that would make a deploy refuse when it is missing).
- Caveat: `wrangler secret put` publishes a new version immediately; the version `779c32bc` therefore carries the CURRENT production code plus the secret, and the next governed deploy builds on top of it. Do not roll back to a version created before the secret was set.

Post-deploy runtime check (read-only, after the Owner's deploy): as an authenticated staff user, `GET /api/v1/staff-mfa/status` must return `available: true`; no enrolment or transition is needed for this check. The key stays unused for any customer or financial path while `LOYALTY_TRANSITIONS_ENABLED` is closed.
