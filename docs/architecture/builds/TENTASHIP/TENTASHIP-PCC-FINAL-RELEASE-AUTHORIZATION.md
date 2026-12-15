# TENTASHIP PCC final release authorization (PCC-19D, draft)

Release identifier: PCC-RELEASE-2026-12 (draft, not issued). Status: **VALIDATED_OWNER_DECISIONS_PENDING**. Not MERGE_READY: hosted CI for the current heads was still running when this was written, and #919 is conflicted.

## 1. Scope and pull requests (state on 2026-12-15)

| PR | Content | State |
|---|---|---|
| #918, #920 | PCC-07 to PCC-12 API and console pages | merged by the Owner |
| #919 | redundant (its commits arrived in #920) | open, conflicted; Owner to close |
| #921 | PCC-13 to PCC-17: Command Centre pages, browser fixture, accessibility and contrast fixes, cross-browser acceptance | open, synchronized with main (head cb408a6c), CI running |
| #925 | customer history tamper evidence, migration 0175, PCC-05 within D3 option A | draft, synchronized with main (head d6fb577f), CI running |
| #926 | decision register | draft, docs only |

Not built: staff account administration, permission grants, runtime configuration (PCC-18C, 18D); they wait for D-2 and D-3.

## 2. Evidence

- Hosted browser acceptance on #921 (earlier head f1621321): 12/12 (Chromium, Firefox, WebKit). Re-run needed on the current head.
- Local: API unit 5535, integration files pcc-04/05-06/07-09/10-12/13-16 pass, web 2856, i18n 66180/66180 on #921; PCC-18 integration 5/5 and page 4/4.
- Accessibility: axe WCAG 2.2 AA clean in Day and Night after fixes; screen-reader pass NOT RUN.
- Localization: 16 active locales and 40 registered; 12 are machine-drafted, unreviewed and activated by the Owner's "Renew record"; no human linguistic review is claimed.
- Security negative controls: five mutations each failed the spec as required.

## 3. Database and infrastructure review (PCC-19B, inspect only)

- Migrations: 0175 (customer sanction hash chain, backfill, immutability triggers). Needs a Neon migration on staging then production, each only on the Owner's instruction naming the environment. Rehearse on a Neon branch or a restored snapshot first; take a snapshot before applying.
- Cloudflare Workers (API) and OpenNext (web) redeploy needed for any release containing these PRs.
- No new environment variables, secrets, cron triggers or R2 buckets. No new feature controls; all existing closed controls stay closed.
- Permission and configuration catalogue synchronization: none until D-2 and D-3.
- Cache: the new history-integrity route is `no-store`; no invalidation needed.

## 4. Deployment plan (PCC-19C)

1. Owner merges #921 then #925 (after green CI and a fresh sync with main).
2. Snapshot the staging Neon branch; apply 0175 to staging; run `customer_sanctions_chain_status` on all customers.
3. Deploy API then web to staging; run the browser workflow against staging; check Command Centre pages per role.
4. Repeat on production after the Owner's separate instruction: snapshot, migrate, deploy, verify, monitor audit log and 5xx for 24 h.
5. Rollback: application rollback by redeploying the previous Worker version; 0175 is additive (new columns, triggers); to roll back drop the triggers and columns only after Owner approval, or restore the snapshot.

## 5. Owner decisions outstanding

D-2, D-3, D-4, D-5 (see `PCC_18_OWNER_DECISION_REGISTER.md`). D-1 option A approved.

## 6. Limitations

No screen-reader pass; machine-only translations; WebKit and Firefox only on the hosted runner; no live-environment evidence; PCC-18C and 18D not built.

## 7. Authorization

Merge authorized by: __________ date: ______
Staging migration and deploy authorized by: __________ date: ______
Production migration and deploy authorized by: __________ date: ______
Owner signature: __________
