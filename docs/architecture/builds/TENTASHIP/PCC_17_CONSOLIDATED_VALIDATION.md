# PCC-17 — Consolidated release validation and Owner decision register

Status: **VALIDATED_OWNER_DECISIONS_PENDING** (see section 8 for the conditions behind this status). Nothing in this record is deployed or activated. No pull request has been merged by the assistant.

Scope: Platform Control Console PCC-01 to PCC-16 plus the browser fixture (PCC-BROWSER). Evidence is from real runs; items not run are listed as NOT RUN.

## 1. Pull request state

| Order | PR | State at validation | Head | Notes |
|---|---|---|---|---|
| 1 | #918 PCC-07–09 API | merged by the Owner | `087c5e9e` on main | |
| 2 | #919 PCC-07–09 web | open, ready for review | `0dfe9d2c` | `main` merged in, no conflicts, hosted checks green before this record |
| 3 | #920 PCC-10–12 | open, ready for review | `73e75ae0` | `main` merged in (conflict in the overview routes file resolved by keeping the superset; schedule row corrected) |
| 4 | #921 PCC-13–16, browser fixture, PCC-17 | open, ready for review | see the PR | contains #919 and #920 history; `main` merged in |

After each Owner merge: merge `main` into the next branch, regenerate the draft shards and manifest from main's versions, and recompute the 12 locale revision hashes (the hashes bind the exact catalogue bytes; `locale-release-policy.test.ts`). #918 did not touch the locale catalogues, so no hash change was needed for #920 or #921 at this stage; #919 does change them, so #920 and #921 will need the recompute after #919 merges.

## 2. Hosted browser acceptance (PCC-17A)

- Workflow `pcc-console-browser.yml` ran on #921: PostgreSQL 18 service, migrations applied (`drizzle-kit migrate`), Chromium installed, fixture started, spec passed (hosted run on the earlier head: 1 test, 45 s).
- Secrets: the fixture proof key is generated per run and masked (`***` in the log); the database URL is masked; no `postgresql://echogrid:echogrid` string appears in the log; no credential is committed.
- The fixture cannot run against staging or production: it throws unless `CI=true`, `PCC_BROWSER_TEST_ONLY=true`, the host is `localhost`/`127.0.0.1`, the database is exactly `echogrid_pcc_browser_test`, there is no query string, and the proof key is at least 32 characters. The API side re-checks `current_database()`. The signing secret is random per run.
- Observation (not a leak): for an account without a platform role the home page still issues its directory request, which the API refuses with 403; the layout shows the access-denied view and the error is only logged server-side.

## 3. Regression integrity (PCC-17B)

Five controlled mutations were applied one at a time in an isolated working copy, the browser spec was run, and each mutation was reverted (`git checkout`); `git status` was clean afterwards and none entered a commit.

| # | Mutation | Spec result |
|---|---|---|
| 1 | layout access check disabled (unauthorized platform access) | FAILED as required (access-denied heading missing) |
| 2 | publishing route opened to support and billing (wrong role) | FAILED as required (support no longer sees the unavailable state) |
| 3 | a connection string rendered into page text (sensitive exposure) | FAILED as required (privacy pattern matched) |
| 4 | configuration workspace shown to all roles (navigation visibility) | FAILED as required (navigation pattern matched) |
| 5 | shuffle control set to true in the fixture (restricted control) | FAILED as required (`TENTASHIP_SHUFFLE_ENABLED` expected false) |

## 4. Accessibility and responsiveness (PCC-17C, 17D)

Tooling: `@axe-core/playwright` 4.10.2 added as a web dev dependency (justification: colour contrast and WCAG rule coverage cannot be verified otherwise; lockfile change is two packages; no runtime impact).

Checks in the spec: axe WCAG 2.0/2.1/2.2 A and AA rules on all nine console pages in Day and Night, after the theme has settled; keyboard Tab sequence (visible, focus indicator, accessible name); one `h1`, one `main`, a navigation landmark; `role="status"` unavailable state; six widths (320, 390, 768, 1024, 1440, 1920) with no horizontal overflow and a reachable navigation; RTL at phone width.

Defects found by axe (all in Day mode; Night mode was clean) and fixed:

1. Workspace chrome (sidebar, mobile header, bottom bar) keeps its dark navy surface in Day mode but used Day-mode text tokens (2.38:1). Fix: re-point the text, accent, border and focus tokens, `--color-accent-700` and `--color-neutral-500` to the Night values inside the chrome only (`workspace.module.css`).
2. Footer links and company line used `text-neutral-400` (2.38:1). Fix: `text-neutral-500`, hover to `neutral-900` with underline (`app-footer.tsx`).
3. `text-neutral-500` on the Day canvas was 4.42:1. Fix: Day `--color-neutral-500` `#5b6b80` (5.06:1).
4. `text-success` and `text-warning` on their 10% tints (3.14:1 and 2.73:1). Fix: Day `--color-success` `#136f33` (5.47:1) and `--color-warning` `#9a5b06` (4.9:1).

Hue families and the brand palette are unchanged; only text-bearing token values were darkened, and only in the Day scope. The change reaches every workspace that uses the shared shell, so it also affects the business dashboard in Day mode; the web unit suite (including the existing theme tests) passes.

Not covered: a screen-reader (NVDA/VoiceOver/TalkBack) pass, automated checks that need a human (reading order meaning, cognitive load), and modal focus management (no console overview page opens a modal; NOT APPLICABLE here).

Cross-browser: Chromium passed locally and on the hosted runner. Firefox and WebKit cannot be downloaded in this session (browser CDN blocked by the network policy), so they run only on the hosted runner via `PCC_BROWSERS=chromium,firefox,webkit`; hosted result: 12/12 passed (section 8).

## 5. Localization integrity (PCC-17H)

Authoritative registry (`packages/shared-types/src/locale-registry.ts`): 40 registered locales, **16 active UI locales** (en, es, fr, ar plus the 12 owner-activated unreviewed drafts hi, ur, fil, bn, sw, lg, tr, de, pt, ru, id, zh-Hans); right-to-left: ar and ur. The historical 12-language assumption was not used.

- Browser: for every active locale the console pages `loyalty`, `configuration` and `access` render with the right `lang` and `dir`, with text different from English, with no raw message paths and no `MISSING_MESSAGE`; RTL locales fit a 390 px phone. PASSED locally (Chromium).
- Static: i18n coverage 66180/66180 on the #921 branch, `i18n-batch2-drafts --require-complete` and `scope --check` pass, the 12 revision hashes reproduce from the catalogue bytes.
- Not covered by the browser spec: dates and numbers on these pages (the overview pages show counts only; formatting is covered by `formats.test.tsx` and `regional-formats.test.ts`, which pass), and validation/permission-denial/confirmation messages (none exist on these read-only pages).
- The twelve drafts remain AI drafts with no human review; the Owner's activation waiver is recorded in the registry. This validation does not change that.

## 6. Security validation (PCC-17F)

Verified by tests against a real PostgreSQL:

- Every Command Centre route is reached with every platform role, an account without a role, and no token (401/403/200 matrix, `pcc-13-16-overviews.integration.test.ts`), plus a guard that fails if a new route is mounted without a matrix row.
- Authority is re-resolved from the database on each request (`requirePlatformRole`); the web registry only mirrors it. The browser spec proves a role that cannot use a workspace gets the API refusal (explicit unavailable state), independent of navigation visibility.
- Responses are counts or sums only, `Cache-Control: no-store`, no names, contact details, content, secrets or derived revenue; configuration lists only `*_ENABLED` flags with the literal values `true` or `false`; operations reports no connection data.
- Payment evidence tables are not read by the console (import-boundary test T24, 9/9 passing).
- Customer data stays inside ACCESS_MODEL_01 D3 "present, not exposed".
- Tenant isolation: the console routes are platform-staff aggregates; business and customer directory access is unchanged and covered by `pcc-04` and `pcc-05-06` integration tests; the broader runtime role and RLS suites run in hosted CI.

Observations (not defects): console reads are counts and are not individually audit-logged; mutating platform actions keep their existing audit trail. Confidential complaints about platform staff are deliberately never counted.

## 7. Consolidated acceptance results (PCC-17I) — branch `claude/pcc-13-16`

| Check | Result |
|---|---|
| API `tsc --noEmit` and `tsc -p tsconfig.test.json` | clean |
| API unit tests (`vitest run src`) | 396 files, 5535 tests passed |
| API integration, real PostgreSQL, fresh database each | pcc-04 3/3, pcc-05-06 2/2, pcc-07-09 3/3, pcc-10-12 2/2, pcc-13-16 4/4, media-01-rbac-authority 8/8, runtime-role-security 16/16 |
| Web full vitest | 336 files, 2856 tests passed |
| Web `tsc --noEmit` | clean (ignoring stale untracked `.next` types) |
| Web eslint | 0 errors, 18 warnings (`no-console` in the e2e specs) |
| Web production build (`next build --webpack`, the project script) | compiled successfully |
| Browser acceptance, Chromium, local | 4 tests passed |
| Migrations | no migration added by this work; the hosted workflow applies the full chain to a fresh PostgreSQL 18 |
| Deployment configuration | `wrangler.toml` files, OpenNext config and migrations unchanged; the fixture is a script and is not referenced from deployed code; only the new workflow file was added |

## 8. Release readiness decision (PCC-17J)

Status: **VALIDATED_OWNER_DECISIONS_PENDING**.

Why not higher:
- Not `MERGE_READY` for the whole set: #919, #920 and #921 are stacked; each must be re-synchronised (and the 12 locale hashes recomputed) after the previous merge, and the Owner has to merge them in order.
- Not `DEPLOYMENT_READY`: nothing is deployed; staging and production need the Owner's instruction; Firefox/WebKit results are verified only for these four tests; no screen-reader pass; the 12 draft languages are unreviewed; the open decisions in section 9 are unresolved.

Hosted three-browser result (run 49624424061, head `f1621321`): **12 of 12 passed** (4 tests each in Chromium, Firefox and WebKit, 5.9 min). Firefox and WebKit are therefore VERIFIED on the hosted runner for these four tests, including axe in Day and Night, six widths and all 16 locales.

## 9. Owner decision register (PCC-17G)

None of these is approved, built or activated by this work.

### D-1 ACCESS_MODEL_01 D3 "present, not exposed" versus the PCC-05 wishlist

- Context: D3 was ratified on 2026-11-13 and amended the same day (`ACCESS_MODEL_01_DESIGN.md` section 3a): platform support and admin see that every customer exists (masked phone, join date, business count, status) and may find one by customer id or full phone; never names, emails, full phone numbers or activity; no browsing of personal details; no export.
- Implemented: masked directory, detail, sanctions, account-report queue, counts in the Command Centre.
- Outstanding requirement (PCC-05 wishlist): free-text directory search, memberships, referrals, rewards, complaints and appeals UI, restrict/reactivate/communication actions, tamper-evident action history, MFA-and-reason reveal.
- Options: (A) keep D3 as ratified and build only the items inside it (restrict/reactivate with audit, tamper-evident history); (B) amend D3 for a narrow, audited reveal behind MFA and a recorded reason; (C) relax D3 broadly.
- Recommended: A now, B later only with a written reveal policy.
- Security: B and C widen exposure of personal data and need retention, access-review and breach-response rules; A adds none.
- Operational: A and the tamper-evident history probably need a migration, which needs your approval before any shared-database apply.
- Authorization required: Owner decision on A/B/C; separate approval for any migration.

### D-2 PCC-12 permission model

- Context: only `support`, `billing`, `admin` exist; `requirePlatformRole` checks them per request; owner-only authority (`platform_owner_designations`, `network:delegate_publisher`) is separate and never delegable. CLAUDE.md rule: the administrator role never confers official direct publication.
- Implemented: read-only access overview (staff counts by role, owner designation fact, audit activity).
- Outstanding: granular staff permissions, session management, staff account administration.
- Options: (A) keep three roles; (B) add named permissions layered over the roles (extend, do not replace), delegated only by the owner; (C) full custom roles.
- Recommended: B, starting with read-only sessions list and revoke, then permissions.
- Security: C risks privilege creep and parallel authorization; B needs a migration, audit of every grant, and a rule that grants are re-checked from the database on each request.
- Operational: staff onboarding and offboarding procedure; break-glass already ruled in ACCESS_MODEL_01.
- Authorization required: Owner decision plus migration approval.

### D-3 Runtime configuration authority (PCC-14)

- Context: configuration is read-only; flags change only through governed deployments. New randomized-reward, badge and drop controls are disabled by default and independent; `NETWORK_FEED_ENABLED` is never touched by them.
- Outstanding: which keys may change at runtime and under what approval.
- Options: (A) stay read-only; (B) runtime toggles for an allow-list of low-risk keys with two-person approval and audit; (C) all `*_ENABLED` keys at runtime.
- Recommended: A until D-2 exists, then B for a short allow-list; never C for money, moderation or publishing controls.
- Security: runtime toggles are an activation path; they must be owner-approved and audited, and must not bypass the deploy and migration governance rules.
- Authorization required: Owner decision naming the allow-list and approvers.

### D-4 OPS-COR-01C publisher language

- Context and current state (from the schedule): the official composer is implemented and component/route tested; it follows the explicit UI preference or the existing locale resolver, keeps an existing revision's language and allows a manual override; no extra content locales or publishing permissions.
- Outstanding: the registration-time default (account language at registration) and the business/customer composers are not evidenced as done in this validation.
- Options: (A) accept the official composer as is; (B) extend to business and customer composers with the same resolver.
- Recommended: B, small and with no new permissions.
- Authorization required: Owner instruction naming the composers.

### D-5 Outstanding OPS-COR-01E follow-ups and related

- Context: the customer HTTP 403 sweep found the only refusals are PHONE_VERIFICATION_REQUIRED and ACCOUNT_DELETION_PENDING; a verified customer is never refused; sweep is a regression test (PR #902 state per the schedule).
- Outstanding: sweep of mutating routes, live-account evidence, cashier display-name edit and per-cashier history, extending the 24-hour edit window to customer posts (OPS-COR-01B covers business posts only).
- Recommended: mutating-route sweep first (read-only evidence, no production access), then the 24-hour window for customer posts.
- Security/operations: live-account evidence needs a production read and the Owner's explicit authorization.
- Authorization required: Owner instruction per item; production evidence only with explicit approval.
