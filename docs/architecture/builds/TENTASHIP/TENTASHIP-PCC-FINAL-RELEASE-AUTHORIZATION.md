# TENTASHIP PCC final release authorization (PCC-19D, draft)

Release identifier: PCC-RELEASE-2026-12 (draft, not issued). Status: **VALIDATED_OWNER_DECISIONS_PENDING**. Not MERGE_READY: hosted CI on the newest heads was not complete when this was written, #919 is conflicted, and D-3 allow-list, D-4 and D-5 are undecided.

## 1. Scope and pull requests (state on 2026-12-15)

| PR | Content | State |
|---|---|---|
| #918, #920 | PCC-07 to PCC-12 API and console pages | merged by the Owner |
| #919 | redundant (its commits arrived in #920) | open, conflicted; Owner to close |
| #921 | PCC-13 to PCC-17: Command Centre pages, browser fixture, accessibility and contrast fixes, cross-browser acceptance | open, synchronized with main (head cb408a6c), CI running |
| #925 | customer history tamper evidence, migration 0175, PCC-05 within D3 option A, broker-role gate pin (Owner-approved) | draft, synchronized with main (head 170fd73b), hosted checks: 31 success, none failed at last look |
| #926 | decision register, PCC-18C staff access and permissions (migration 0176), PCC-18D configuration governance, read-only staff and configuration workspaces | draft, stacked on #925 |

Built under the Owner's approval of D-2 and D-3 (conditional): staff directory, role and status changes, session revocation, owner-only grants, configuration catalogue (no runtime writes). Not built: staff invitation by email, a write UI for staff and configuration, any runtime-writable control.

## 2. Evidence

- Hosted browser acceptance on #921 (earlier head f1621321): 12/12 (Chromium, Firefox, WebKit). Re-run needed on the current head.
- Local on the governance head: API unit 421 files / 5847 tests; integration (fresh database each): pcc-04 3/3, pcc-05-06 2/2, pcc-18 customer history 5/5, pcc-18c staff access 8/8, media-01-rbac-authority 8/8, runtime-role-security 16/16, customer-data-inventory 2/2, privacy-lifecycle 35/35; web src/i18n+src/lib+src/app/platform 153 files / 1607 tests; i18n 66348/66348; db:check OK.
- Earlier local on #921: web full 2856, API integration pcc-07-09, 10-12, 13-16 pass.
- Accessibility: axe WCAG 2.2 AA clean in Day and Night after fixes; screen-reader pass NOT RUN.
- Localization: 16 active locales and 40 registered; 12 are machine-drafted, unreviewed and activated by the Owner's "Renew record"; no human linguistic review is claimed.
- Security negative controls: five mutations each failed the spec as required.

## 3. Database and infrastructure review (PCC-19B, inspect only)

- Migrations: 0175 (customer sanction hash chain, backfill, immutability triggers) and 0176 (`platform_staff_grants`, additive, append-only trigger). The runtime-role manifest gained `platform_staff_grants` (INSERT, SELECT, revocation-column UPDATE); re-run the provisioning SQL after the migration. Needs a Neon migration on staging then production, each only on the Owner's instruction naming the environment. Rehearse on a Neon branch or a restored snapshot first; take a snapshot before applying.
- Cloudflare Workers (API) and OpenNext (web) redeploy needed for any release containing these PRs.
- No new environment variables, secrets, cron triggers or R2 buckets. No new feature controls; all existing closed controls stay closed.
- Permission catalogue: code-defined (eight names) and enforced by the 0176 CHECK; a unit test keeps both identical. Configuration catalogue: code-defined (63 controls), kept exact by a drift test; no database synchronization.
- New routes: `/platform/staff/*`, `/platform/configuration` (admin only, owner-only for changes).
- Cache: the new history-integrity route is `no-store`; no invalidation needed.

## 4. Deployment plan (PCC-19C)

1. Owner merges #921 then #925 (after green CI and a fresh sync with main).
2. Snapshot the staging Neon branch; apply 0175 to staging; run `customer_sanctions_chain_status` on all customers.
3. Deploy API then web to staging; run the browser workflow against staging; check Command Centre pages per role.
4. Repeat on production after the Owner's separate instruction: snapshot, migrate, deploy, verify, monitor audit log and 5xx for 24 h.
5. Rollback: application rollback by redeploying the previous Worker version; 0175 is additive (new columns, triggers); to roll back drop the triggers and columns only after Owner approval, or restore the snapshot.

## 5. Owner decisions outstanding

D-2 approved; D-3 conditionally approved (allow-list not named); D-4 and D-5 open (see `PCC_18_OWNER_DECISION_REGISTER.md`). D-1 option A approved.

## 6. Limitations

No screen-reader pass (no screen reader is available in this environment); machine-only translations; PCC-18E browser acceptance does not yet cover the two new workspaces; WebKit and Firefox only on the hosted runner; no live-environment evidence; PCC-18C and 18D not built.

## 7. Authorization

Merge authorized by: __________ date: ______
Staging migration and deploy authorized by: __________ date: ______
Production migration and deploy authorized by: __________ date: ______
Owner signature: __________
