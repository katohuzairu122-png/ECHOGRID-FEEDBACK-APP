# OD-38 — staging release plan (PREPARED, NOT EXECUTED)

Status: PLAN ONLY. Nothing in this document has been run. No bucket is provisioned, no binding added, no migration applied, no feature switched on, nothing deployed. Every step below needs the Owner's explicit instruction (CLAUDE.md standing release rules).

## 1. Scope of the release candidate

OD-33 (merged) · OD-34 R2 media storage (#760) · OD-35 (merged) · OD-36 (merged) · OD-37 card library: LP-01..LP-07 customer cards, business images (#762–#765), plus the final block in this work: customer QR on cards, custom stamp images, image-pipeline hardening (idempotent duplicate upload, tighter logo/stamp caps), logo plate. LP-08 stays unavailable (`NEEDS_ITEM_LEVEL_EVIDENCE`). No pricing change. No BRAND-01. Tentaship flags (`TENTASHIP_BADGES_ENABLED`, `TENTASHIP_SHUFFLE_ENABLED`, `TENTASHIP_DROPS_ENABLED`) stay off; `NETWORK_FEED_ENABLED` untouched.

## 2. Order of operations (each needs Owner approval)

1. Merge sequence per `OD-37-PR-MERGE-AND-CI-PROCEDURE.md`; hosted CI green on every exact head SHA.
2. Record environment identity: confirm the target is the **staging** Cloudflare account/Worker names and the staging Neon branch (never production). Record account id, Worker names, Neon project/branch ids in the release record before any change.
3. Neon restore point: create a snapshot/branch of the staging database before migrating (rollback anchor).
4. Apply pending migrations to **staging only**, in order (this work adds **none**): `0135_od33_business_verification` and `0136_od34_media_kinds` if not already applied. Verify with the migration ledger (`__drizzle_migrations`) before and after; `0136` widens a CHECK (kinds + size 1..5 MiB) and is additive.
5. Provision the staging R2 bucket `tentaship-staging-media` (private, no public access, no custom domain); add the `ASSET_BUCKET` binding (commented block already present in `apps/api/wrangler.toml`) for the **staging** Worker only. The verification-evidence bucket (`EVIDENCE_BUCKET`) is separate and is not needed for card images.
6. Deploy API then web to staging (the existing staging deploy workflow, Owner-approved gate).
7. Only then set `BUSINESS_ASSETS_ENABLED=true` **and `CARD_DESIGNS_ENABLED=true`** on the staging API (both in `[env.staging.vars]`, both Owner-authorized 2026-12-04, staging only). The card designer is gated by `CARD_DESIGNS_ENABLED`: without it the designer answers 404 and shows "Card design is not available for your business yet", so images cannot be reached (found in staging review). Fail-closed: any other value, or a missing `ASSET_BUCKET`, leaves image routes 404/503.
8. Run the staging smoke tests (section 5).
9. Owner visual acceptance on staging (checklist in `OD-37-FINAL-CARD-LIBRARY.md`).

## 3. Requirements and switches

| Item | Requirement |
|---|---|
| `ASSET_BUCKET` | R2 binding on the API Worker; absent ⇒ every image write and the customer media route return 503 (never stored elsewhere). |
| `CARD_DESIGNS_ENABLED` | exact string `true` on the API; default off. Gates the card designer and published card designs (migration 0123, applied on staging). Required for the image test path. |
| `BUSINESS_ASSETS_ENABLED` | exact string `true` on the API; default off. Controls business upload/retrieval and customer card media. |
| Web | No new binding. Uses the same-origin proxy `/loyalty/dashboard/[businessId]/programme-media/[slot]` and `/dashboard/loyalty/card/asset/[id]`; CSP stays `img-src 'self' data: blob:`. |
| Customer QR | No new switch or secret: reuses the existing identity QR (`GET /loyalty/me/customer-qr`, 24 h token, revocation epoch). |
| Migrations | None added by the final block. Pending from earlier blocks: 0135, 0136 (verify against the staging ledger). |

## 4. Technical per-file limits (security caps, not commercial allowances)

card_logo 1 MB (tightened from 2 MB) · card_stamp 512 KB (tightened from 2 MB) · card_background 3 MB · reward_image 3 MB · profile_logo 2 MB · profile_cover 5 MB · illustration 3 MB. Dimensions per kind are validated from the file header; PNG/JPEG/WebP only; metadata stripped; no limit was raised.

## 5. Storage cost estimate (Cloudflare R2 Standard; estimate from the OD-34 record, not a quote)

Rates: $0.015/GB-month storage; Class A $4.50/M; Class B $0.36/M; egress free; free tier 10 GB, 1 M Class A, 10 M Class B per month. Worst-case card imagery per business (logo 1 MB + earned and unearned stamps 2 × 0.5 MB + background 3 MB + product 3 MB) ≈ 8 MB (previous caps ≈ 11 MB). 1,000 businesses ≈ 8 GB (inside the free tier); 10,000 businesses ≈ 80 GB ≈ $1.05/month. Reads are cached privately by the browser for 5 minutes on the customer route.

## 6. Staging smoke tests (to run after step 7)

1. Business owner uploads a logo, earned and unearned stamp, background and product image → 201; list shows `ready`; re-upload of the same file returns the same item (200).
2. Invalid uploads refused: SVG, wrong declared type, oversized, non-square stamp.
3. Designer preview shows all images; publish succeeds; an unpaired stamp image is refused.
4. Customer card shows logo/background/product/stamps via the proxy; customer media route returns the exact stored bytes (checksum verified); a non-member gets 404.
5. Customer **Show QR**: opens, QR scans at the cashier as identity only; a scan alone awards nothing; expired QR renews; sign-out shows the sign-in message.
6. Remove an unused asset → object deleted; removing an in-use asset → 409.
7. With `BUSINESS_ASSETS_ENABLED` unset → image routes 404 and cards render with icon/colour fallbacks.
8. Arabic RTL, Day and Night, mobile and desktop spot checks.

## 7. Rollback

- Feature: set `BUSINESS_ASSETS_ENABLED` back to anything other than `true` (cards fall back to colours/icons immediately; no data is lost).
- Code: redeploy the previous Worker versions (Cloudflare keeps prior versions).
- Data: migrations are additive; if the database must revert, restore from the pre-migration Neon snapshot (step 3). R2 objects are tenant-keyed and can stay or be deleted from the dashboard; the registry keeps removed rows as evidence.

## 8. Acceptance still required (not done)

Real R2 write/read/delete on the staging bucket; deployed Worker behaviour; real device QR scan at a cashier; Owner visual acceptance. All local evidence in this repository is synthetic (in-memory object store, static/hydrated component fixtures, disposable local PostgreSQL).
