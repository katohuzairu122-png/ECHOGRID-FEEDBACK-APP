# SCREEN-01F / 01G / 01H — reports, notices, appeals (build record)

**Status: IMPLEMENTED, TESTED LOCALLY. Not applied to any shared database, not deployed, not activated.** One batch, one pull request (Owner instruction). Migration `0161_community_moderation` is not applied anywhere shared. Every number (30-day appeal deadline, 10 reports per customer per day, reviewer roles) is a PROPOSED DEFAULT from `COMMUNITY_ENFORCEMENT_AND_APPEALS_MATRIX.md`, not an approved value. Nothing here is legal text.

## Purpose and scope
Builds what the policy promises and direct publication needs before it may ever be activated: reports on business posts, human triage, statements of reasons, appeals with reviewer separation, and acceptance evidence. Business Community posts only.

## Architecture
| Piece | Where |
|---|---|
| Pure vocabulary (reasons, urgency, appealable kinds, reviewer role rule) | `packages/shared-types/src/community-moderation.ts` |
| Tables + guards | migration `0161`, `db/schema/community-moderation.ts` |
| Service | `network/community-moderation.service.ts` |
| Customer report route | `POST /network/reports/:handle` (`network-report.routes.ts`) |
| Moderator routes | `/platform/network`: `GET /reports`, `GET /reports/:handle/rescreen`, `POST /reports/:handle/hide|dismiss|confirm`, `GET /appeals`, `POST /appeals/:id/decide` (permission `network:moderate`, re-resolved per request) |
| Business routes | `GET /network/business-posts/notices`, `POST /network/business-posts/notices/:id/appeal` (`network:post`) |

Tables: `business_post_reports` (the only mutable one: open to resolved once), `community_moderation_notices`, `community_appeals`, `community_appeal_decisions` (append-only, no TRUNCATE). None stores post text. The reporter is never returned to the author or in a notice.

## Rules enforced by the database (not only the service)
- A report must name a business post of the stated business; a resolved report is immutable; reports are never deleted.
- A notice must name an action and post of the same business.
- An appeal must match its notice's business and action, the notice kind must be appealable, and the deadline must not have passed (database clock). One appeal per notice.
- An appeal decision cannot be made by the person who recorded the contested action, the filer, or anyone who approved or decided any revision of that post. Administrator-only appeals (S1 or level 2) are enforced in the service.

## Behaviour
- Existing `reject` and `suspend` of a business post now write the ledger event and its notice in one transaction (`recordWithNotice`); a level rise adds a `level_change` notice. Human approval is unchanged.
- Report triage: urgent reports (threat, scam, illegal) allow **hide pending review**: the post is suspended, no enforcement event is written, the report records the hide. Dismissal restores it; confirmation writes the `post_removal` event and notice. Re-screening is stateless and uses the current policy.
- Appeals: upheld changes nothing; overturned voids the event (a new `voided` row) and restores a removed post only if it is still suspended on the same live revision, inside its expiry, and a fresh screening is clean; modified voids it and records a replacement event with its own appealable notice.

## Verification (local, real PostgreSQL)
- `community-moderation-appeals.integration.test.ts`: 12 passed (fresh database).
- Regression: community-direct-publication 21, network-business-posts 16, network-posts 31, community-screening 10, moderation-history 2, runtime-role-security 16, business-distribution 13, draft-publication 30 (21 skipped by the suite).
- Unit: 4 new tests; API unit suite 5584 passed; the migration-governance journal check passes only after the migration is committed (it reads `git show HEAD:`).
- Tenant-reference precheck: `NO_TENANT_MISMATCH_FOUND`, specification covers the catalog (five FKs classified GUARDED_BY_TRIGGER).
- Rollback rehearsal (`rollback/0161_rollback.sql`): schema after migrating 0161 then rolling back is identical to the 0160 baseline (dump differs only in the random `\restrict` token).
- Browser acceptance: NOT RUN. There is no web screen in this batch.

## Not built / open (Owner decisions or authorization needed)
1. Web screens and copy (report button, queues, notices, appeal form), 12 languages, i18n gate.
2. Reports by business users on other businesses' posts.
3. Notice delivery to the business's registered contact (in-app read only today).
4. Administrator reinstatement: the matrix conflicts with the ledger (S1 expires after 365 days; "explicit reinstatement, minimum 365 days"). Needs a ruling.
5. Counsel items L-3, L-4, L-7 (notice content, reporter messaging, retention) remain open.
6. Retention periods for reports, notices and appeals are unset.

## Activation
Unchanged and separate: Owner instruction for shared migrations (0155 to 0161), counsel review, approved wording and numbers, staffed queue, then controls. Rollback: `rollback/0161_rollback.sql` on a backed-up database only; export the evidence rows first.

## Changelog
- 2026-12-11: created with the SCREEN-01F/01G/01H batch.
