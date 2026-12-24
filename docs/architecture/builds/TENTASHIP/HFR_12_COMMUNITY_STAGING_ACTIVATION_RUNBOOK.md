# Moderated Community publication: staging activation readiness (HFR-12)

Purpose: everything needed to switch moderated customer Community publication on in STAGING, prepared and checked, and nothing activated. Production is out of scope.

## State found (read-only, 2026-12-24)
| Item | Staging |
|---|---|
| Code | merged on main (customer posts, moderation API, moderation screen, appeals, reports) |
| Migrations | 206 applied through 0205 by the governed workflow (run 51661661366); no Community migration is pending |
| `COMMUNITY_CUSTOMER_POSTS_ENABLED` | `"true"` in `[env.staging.vars]` (already part of the staging configuration; the API gates every route behind it) |
| `COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED`, `COMMUNITY_INTERACTIONS_ENABLED`, `COMMUNITY_CUSTOMER_MEDIA_ENABLED`, `NETWORK_FEED_ENABLED` | absent (closed) |
| Approved Community terms | 1 published, 1 current |
| Customer Community profiles / posts | 0 / 0 |
| Community Point issuance | closed in code in every deployed environment |

## What "moderated" means here (unchanged)
Every customer post enters `pending`; only a platform administrator holding `network:moderate` can approve or reject (with an approved reason code); reports and appeals use the existing queues; every decision is written to the audit log; reporter identity is never shown. Direct publication stays off.

## Activation checklist (Owner-controlled; nothing here is run by this block)
1. Confirm a named platform administrator account exists on staging with `network:moderate` (only the `admin` platform role holds it).
2. Confirm the published Community terms are the intended version and the 12 draft locales stay unreleased (English, French, Spanish and Arabic only).
3. Deploy the main commit to staging through the governed `deploy-staging` workflow (Owner approval, phrase `DEPLOY_STAGING`). Deployment is NOT part of this block.
4. Run the staff moderation browser acceptance against staging with a synthetic customer and the named administrator: submit a post, see it pending, approve one, reject one with a reason, remove a published one, file and resolve a report, confirm the audit rows. (`w4-acceptance/customer-post-moderation.spec.ts` is the local equivalent.)
5. Confirm the queue is empty again and no real customer content was touched.
6. Record the result in `FOLLOW_UP_SCHEDULE.md`; any production step needs the Owner's separate instruction.

## Risks
- The moderation screen copy is English only (the reviewed catalogues are digest-locked); French, Spanish and Arabic staff would see English labels until the translation process runs.
- There is no operator MFA facility, so moderator accounts rely on password sign-in alone until the Owner authorizes one.
