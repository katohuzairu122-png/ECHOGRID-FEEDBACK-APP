# CP2 — Community post images: release readiness (storage, migration, ordering)

Status: documentation only. Nothing here has been provisioned, migrated, deployed or activated. Release authorization: NOT GRANTED.

## Purpose and scope
How the Community post-image stack (#826 → #828 → #831) reaches staging and production without surprises. Covers the storage binding, permissions, migration 0154, the independent control, ordering and rollback.

## What exists today (verified)
| Item | Evidence | Status |
|---|---|---|
| `ASSET_BUCKET` binding in `apps/api/wrangler.toml` → `tentaship-production-media` (and the staging environment binding to `tentaship-staging-media`) | wrangler.toml (`[[r2_buckets]]`, OD-34/OD-38) | declared |
| The buckets exist | Read-only R2 bucket listing on the owner's Cloudflare account on 2026-12-09: `tentaship-production-media` (created 2026-12-04), `tentaship-staging-media`, plus the two verification-evidence buckets | verified (names and creation dates only) |
| Public access / custom domain / CORS on the media bucket | not inspected | UNKNOWN — see "Storage checks before activation" |
| Production `[vars]` set the other feature controls to "true", including `NETWORK_BUSINESS_PUBLISHING_ENABLED`, `NETWORK_FEED_ENABLED`, `NETWORK_BUSINESS_DISTRIBUTION_ENABLED` | wrangler.toml | declared |

Consequence: because the binding and the publishing control already exist, merging and deploying this stack would have switched post images on by default. That is why CP2-05 adds a dedicated control.

## Independent control (CP2-05)
`COMMUNITY_POST_IMAGES_ENABLED` — exact `"true"` only; absent/anything else = closed. It is deliberately NOT present in any `wrangler.toml` `[vars]` (a unit test asserts this). Closed means:
- no upload route and no business preview route (generic 404);
- a post cannot reference a picture (422 `NETWORK_IMAGE_INVALID`);
- the Feed never carries `imageHandle`; the customer image route is closed;
- text posts, existing rows and stored objects are unaffected. Toggling is reversible and never deletes anything.

Activation (Owner only): set the variable on the target Worker (staging first), redeploy. Rollback: remove the variable and redeploy.

## Storage requirements
- Binding name `ASSET_BUCKET` (R2). The API worker needs read/write on the bound bucket only (a Worker binding grants this; no API token is involved).
- Objects are written under `business-assets/{businessId}/{assetId}` with `sha256` and `businessId` custom metadata; every read re-verifies both. Images are served ONLY through the authorized API routes, never by bucket URL.
- Storage checks before activation (not performed here): confirm the media bucket has no public access (`r2.dev` subdomain disabled) and no custom domain, so unapproved/pending post images cannot be fetched by URL; confirm any CORS policy does not matter (nothing is served cross-origin).
- Size: post images ≤ 3 MB, 200–3200 px, PNG/JPEG/WebP; metadata stripped before storing.

## Migration 0154
`apps/api/drizzle/0154_network_post_image.sql` (journal idx 154). Reconciled 2026-12-09: main's journal ends at 0153 (`0153_reward_notify_customer_inbox`); no other open PR (#826–#830) adds 0154 or later. Re-check immediately before merge; if another PR takes 0154, regenerate and renumber.

Contents: adds nullable `network_post_revisions.image_asset_id` (FK `business_assets.id`), extends the `business_assets.kind` check with `post_image`, and replaces `network_revision_guard()` so a submitted revision's image is immutable. Additive and backward compatible: existing rows are unchanged; the old API ignores the column.

Rehearsal evidence: applied on a disposable local PostgreSQL via `drizzle-kit migrate`; integration tests pass against it. NOT applied to any shared database. Shared-database application needs the Owner's explicit instruction and the migration-governance procedure (`docs/MIGRATION-GOVERNANCE.md`): restore point first, then apply, then verify.
Rollback: the column is additive; roll back by deploying the previous API build (it ignores the column). Do not drop the column or restore the old guard function without a data review.

## Deployment ordering
1. Merge #826 → #828 → #831 (Owner merges; each retargeted to main in order; hosted CI runs on each against main).
2. Apply migration 0154 to staging (Owner authorization, restore point first). Verify the ledger.
3. Deploy API then web to staging with `COMMUNITY_POST_IMAGES_ENABLED` still absent; run the smoke test: text posts work, image routes answer 404.
4. Optionally enable the control on staging; run the CP2 browser journey (see below) against staging data; check the bucket has no public access.
5. Production: same order (migration, API, web), control absent. Enabling in production is a separate Owner decision.
The API must be deployed after the migration (the new code reads the column); the web can follow the API. The previous API build works against the migrated database.

## Verification assets
- `apps/api/test/integration/community-post-image-journey.integration.test.ts`, `network-business-posts.integration.test.ts` (PostgreSQL).
- `apps/web/e2e-local/cp2-image-journey.local.spec.ts` with `apps/web/playwright.cp2-local.config.ts` and `apps/api/scripts/acceptance/cp2-image-seed.ts`: local-only browser acceptance against a disposable stack (not part of hosted CI; refuses non-local databases). Start the API with `--var COMMUNITY_POST_IMAGES_ENABLED:true` and the Feed, publishing and distribution controls.
