# CL-01 MASTER-INFRA: infrastructure evidence (2026-12-18)

Assignment TENTASHIP-OD-MASTER-01-CL, block CL-01. Source changes are separated from infrastructure operations; each operation records what actually ran.

## 1. Source changes (this PR)

| Item | Change | Evidence |
|---|---|---|
| Automatic `APP_VERSION` | `apps/web/src/lib/app-version.ts` derives the version from the build commit (first 12 characters of `GITHUB_SHA`; an explicit `APP_VERSION` wins); `next.config.ts` inlines it at build time, so every governed web build is stamped with the pinned release commit and no operator variable is needed | 5 unit tests; `next build` run locally with a commit set, and that 12-character value was found in the compiled `quality-report` server chunk |
| Runtime-role provisioning | New governed workflow `.github/workflows/provision-runtime-role.yml` (target staging or production, full SHA equal to the tip of main, confirmation phrase, environment approval). Applies the committed grant list in one transaction with no login attached, then runs the committed verification, which must return zero rows | Shell steps rehearsed locally: manifest check, apply twice (idempotent), verification zero rows, and a deliberately added privilege is reported |

## 2. Findings

- **Staging runtime role is stale.** `echogrid_app_runtime` exists on staging as NOLOGIN (read-only catalog query, no change made). It carries 609 table grants against 661 expected for the current schema (292 public tables on both), and no grants on the new `operational_inbox_*` and `partner_capability_*` tables. The workflow above closes this gap. Not yet run.
- **No login, no cutover.** The application still connects as the owner role on both environments. Creating a login needs a password that must not enter the repository and a Hyperdrive rebinding; both are Owner decisions (see section 4).
- **Migration runner rehearsal (previously blocked).** The blocker was that the Neon host was unreachable from the build environment, so `drizzle-kit migrate` could not be rehearsed on a Neon branch. It is superseded by real execution: the governed runner applied 0183 to 0185 to staging (run 50197937313, ledger 186 rows, "186 repository migration(s) are applied (173 exact SQL hash match(es))"). Branch `br-shy-queen-aueufksu` was not touched.
- **`api.infini-cus.com` HTTP 525.** Reproduced (Cloudflare edge answers 525, an origin TLS handshake failure; `infini-cus.com` answers 200). No repository file, Worker route or binding references this hostname: the web Worker reaches the API through the workers.dev URL, and the API Worker declares no routes. So the 525 does not sit on the product path. Repair needs the Cloudflare DNS record for the host (what it points at) and was not possible here because reading the zone records was refused by the session's permission control. External dependency recorded; no DNS or route was changed.
- **Environment reconciliation (`apps/api/wrangler.toml`).** Production and staging declare the same variables except three staging-only controls (`COMMUNITY_SCREENING_ENABLED`, `GOV_ENG_TRACE_ENABLED`, `NETWORK_OFFICIAL_MEDIA_PREFLIGHT_ENABLED`). No `*_ENABLED` value differs between them where both are set. Production sets 29 controls to `"true"`, including the prize-era `TENTASHIP_SHUFFLE_ENABLED`, `TENTASHIP_BADGES_ENABLED`, `TENTASHIP_DROPS_ENABLED` and `NETWORK_FEED_ENABLED`; reconciling these belongs to CL-02.
- **Release gating confirmed.** Staging migration run 50197937313 required the commit SHA, the confirmation phrase and the `staging` environment approval; main CI was green on that commit first.

## 3. Rollback and recovery (current mechanisms, verified present)

- Database: take a Neon snapshot of the production branch before any production migration; restore with the Neon restore flow. The migrations in this release are additive (tables only), so the safe rollback is to leave them in place and redeploy the previous commit.
- Code: redeploy the previously deployed commit through the governed deploy workflows (the production workflow requires the SHA to be the current tip of main, so a rollback is a revert commit on main followed by a new governed dispatch).
- Runtime role: the group role is NOLOGIN and unused by the application, so provisioning and verification cannot affect running traffic; re-running is idempotent; to undo, `REVOKE ALL` on the listed tables from the group.

## 4. Open items and external dependencies (not done by this PR)

1. Run the new provisioning workflow on staging, then production (needs the Owner's environment approvals).
2. Runtime-login creation and Hyperdrive cutover (password out of band; Owner decision; needs a staging soak).
3. `api.infini-cus.com`: inspect the Cloudflare DNS record and either attach the host to the API Worker as a custom domain or remove the stale record.
4. Prize-era controls and the remaining CL-01 items not covered above (restricted pre-launch access-control audit, deployed-environment smoke tests) continue in CL-02 and CL-05.
