# OD-34 — R2 media storage (implementation record)

Status: IMPLEMENTED — VALIDATION PENDING (CI). Nothing is provisioned, bound, migrated or activated. Provider: Cloudflare R2 Standard only (no other provider introduced).

## What was reused (nothing duplicated)
`AssetStore` contract, `R2AssetStore`, `business_assets` registry, `validateImageUpload`, CONT-20 routes and their `BUSINESS_ASSETS_ENABLED` switch.

## What changed
| Area | Change |
|---|---|
| Kinds | `business_assets` now accepts `reward_image` and `illustration` in addition to card_logo/card_stamp/card_background/profile_logo/profile_cover (migration 0136; registry CHECK widened, size CHECK 1..5 MiB). |
| Size limits (per kind, server-enforced from Content-Length and again from the bytes) | logo 2 MB (card_logo, card_stamp, profile_logo), cover 5 MB, card background 3 MB, reward image 3 MB, illustration 3 MB (assumed; Owner to confirm), verification document 10 MB. |
| Metadata | `image-sanitize.ts` strips EXIF/GPS/XMP/comments/text chunks/timestamps from PNG, JPEG and WebP without decoding; colour and transparency data kept. `prepareImageUpload` validates → strips → re-validates; the stored bytes, size, dimensions and SHA-256 describe the cleaned image. |
| Evidence boundary | Verification documents (PDF/PNG/JPEG/WebP ≤ 10 MB) use a SEPARATE bucket binding `EVIDENCE_BUCKET`, a separate switch `VERIFICATION_EVIDENCE_ENABLED` (exact "true", default off) and the private `business_verification_evidence` registry. PDFs with JavaScript/Launch/EmbeddedFile/OpenAction/AA/RichMedia/SubmitForm/GoToR/GoToE/XFA/Encrypt are refused. Upload: business Owner/Admin (`profile:submit`). Read: platform admin only (`verification:review`), audited, `attachment`, `no-store`, `nosniff`. No public or business-facing read route exists; the public asset routes address only `ASSET_BUCKET`/`business_assets`. |
| Tenant isolation | Object path `businesses/{businessId}/assets/{id}` plus a businessId stamp and SHA-256 re-checked on every read (existing contract); evidence rows are fetched by businessId AND id. |

## Not included (needs a decision or a later block)
- Public handle-scoped delivery of published profile logo/cover (a public route or custom domain). Draft/unpublished media stay on the authenticated route only. Needs Owner choice: Worker-served route vs. R2 custom domain.
- Web upload UI for assets and evidence.
- Antivirus scanning (no scanner provider added; PDF active-content refusal is the control).

## Staging configuration (prepared, NOT applied)
Two private buckets in the staging Cloudflare account, no public access, no custom domain: `tentaship-staging-media` → `ASSET_BUCKET`, `tentaship-staging-verification-evidence` → `EVIDENCE_BUCKET`. Commented block in `apps/api/wrangler.toml` under `[env.staging]`. Flags: `BUSINESS_ASSETS_ENABLED` and `VERIFICATION_EVIDENCE_ENABLED` stay unset until the Owner activates them.

## Cost estimate (rates verified from Cloudflare R2 pricing documentation; estimate, not a quote)
Standard storage $0.015/GB-month; Class A (writes/lists) $4.50 per million; Class B (reads/heads) $0.36 per million; egress free; free tier 10 GB-month, 1 M Class A, 10 M Class B per month; usage billed rounded up.
Worst-case image footprint per business (one of each): 2+2+3+3+5+3 MB ≈ 18 MB; with 10 verification documents ≈ +100 MB cap, typically a few MB.
| Scenario | Storage | Monthly storage cost |
|---|---|---|
| 100 businesses × 18 MB images + 10 MB documents | ≈ 2.8 GB | $0 (inside 10 GB free) |
| 1,000 businesses (same) | ≈ 28 GB | (28−10) × 0.015 ≈ $0.27 |
| 10,000 businesses (same) | ≈ 280 GB | (280−10) × 0.015 ≈ $4.05 |
Operations: each upload ≈ 1 write (+1 head on delete); each authenticated view ≈ 1 read. Even 10 M views/month beyond the free tier ≈ $0.36 per million. Public delivery should be cached at the edge, so reads stay small. Assumptions are mine (counts and sizes); real usage will differ.

## Monitoring
R2 dashboard metrics (storage, requests) per bucket; Cloudflare billing notifications; API alerts already fire on storage failures (`STORAGE_FAILED` 5xx). Recommended: alert at 80% of the free storage tier; review `business_assets` and `business_verification_evidence` row counts monthly.

## Lifecycle policies (recommended; apply only on Owner approval)
- Both buckets: abort incomplete multipart uploads after 7 days (Cloudflare's default already).
- Media bucket: no expiry for ready assets. Removed assets are deleted by the API at removal time.
- Evidence bucket: retention is a legal decision (Owner): do NOT add an expiry rule until a retention period for rejected/revoked businesses is ruled. Objects of businesses that never submit can be reviewed manually.
- Consider a bucket lock rule on the evidence bucket only after a retention period is ruled, because locks also block lifecycle deletion.

## Verification
Unit: image-prepare (metadata strip PNG/JPEG/WebP, limits), evidence-validation and 10 MB store. Integration (local PG16): business-assets + business-verification pass with 0136 applied. Live R2 behaviour NOT RUN (no bucket).
