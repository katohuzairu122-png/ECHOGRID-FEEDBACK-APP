# OD-37 — final card library completion (blocks 6–8, logo consistency, acceptance evidence)

Status: IMPLEMENTED — HOSTED CI AND OWNER ACCEPTANCE PENDING. Nothing is merged, deployed, migrated or activated. All evidence is local and synthetic (in-memory object store, disposable local PostgreSQL, static and hydrated component fixtures). No migration was added by this work.

## 1. What changed (one engine, nothing duplicated)

| Block | Change | Reused (unchanged) |
|---|---|---|
| 6 Customer QR | `CardQrAction` (client): prominent **Show QR** button under every customer card (LP-01..LP-07), opens an accessible dialog, loads the QR lazily through `loadCardQrAction` (status `ok / unavailable / unauthorized`, session redirects pass through), renders the existing `CustomerQrDisplay` (auto-renew, replace/revoke), shows the "a scan alone is not proof of purchase" note, drops the credential from memory on close. The button sits beside the card, not inside it (the card is `role=progressbar`, whose children are presentational). | `GET /loyalty/me/customer-qr`, revoke route, 24 h identity-only HS256 token with nonce and revocation epoch, `CustomerQrDisplay`, scanner/cashier controls. No new credential, secret or endpoint. |
| 7 Custom stamps | Two new customer media slots `earned_stamp` / `unearned_stamp` (design keys `earnedStampAssetId` / `unearnedStampAssetId`, asset kind `card_stamp`); designer pickers, upload (kind `card_stamp`), live preview; face draws the pair, **pair-or-nothing** (if either is missing/removed neither is offered), per-image fallback to the icon/colour stamp on load failure (`StampImage`); above 20 stamps the bar is used. Purely presentational: earned count and state still come only from the engine. | `CardDesign` validator, `SLOT_KIND`, publish gate (`checkPublishable`, "earned needs unearned"), asset registry, `AssetStore`, customer media route and same-origin proxy, flags. |
| 8 Validation | End-to-end integration test on real route handlers + real services + PostgreSQL + synthetic R2 (below). Found and fixed a defect: **uploading the same image twice for one purpose returned HTTP 500** (unique index `business_assets_business_hash_kind_uq`). Now idempotent (200, same library item); a racing duplicate returns a clear 409 `ASSET_DUPLICATE`. | Existing upload route, `prepareImageUpload`, registry. |
| Size policy | card_logo 2 MB → **1 MB**, card_stamp 2 MB → **512 KB** (tightenings only; background 3 MB, product 3 MB unchanged; profile/illustration unchanged; nothing raised). Technical per-file caps, not commercial allowances. Web client caps aligned. | `MAX_BYTES_BY_KIND`, `KIND_LIMITS`. |
| Logo consistency | Banner layout put the logo on the accent colour, so an accent-coloured logo vanished. The logo now sits on a plate in the card's *other* colour (card colour on the banner, soft accent tint elsewhere); the picture is never altered; a failed image is omitted; long names wrap. | Protected platform logo, palette, typography, design system untouched. No BRAND-01. |

## 2. Security statements (verified by tests)

- QR is identity only; a scan awards no points, stamps or rewards and is never proof of purchase (API suites + on-screen note). No token appears in server HTML before the dialog is opened (browser test). Unauthorized shows a sign-in message, no QR, no retry.
- Customers name a **slot**, never an asset; the server resolves it from the business's own published design, tenant-scoped, ready assets only, checksum re-verified (tampered bytes are never served — tested).
- Cross-tenant asset in a design slot, wrong kind (a logo as a stamp), missing asset and unpaired stamp are all refused at publish (`CARD_DESIGN_NOT_PUBLISHABLE`).
- Customers cannot edit rules, balances, eligibility or progress: the only control on a customer card is Show QR (asserted in 72 Chromium checks).

## 3. Image pipeline results (integration, `card-image-pipeline.integration.test.ts`, 12 tests)

Upload (all five kinds, metadata stripped) · idempotent re-upload · invalid: type mismatch, SVG, non-square stamp, too many pixels, too small, over-cap logo / stamp / background, unknown kind · storage failure fails closed (503, no pending row left), missing bucket 503, flag off 404 · designer check accepts asset ids for every slot and refuses links/non-ids · unpublished design shows nothing · publish gate (wrong kind, cross-tenant, missing, unpaired) · publish → card lists exactly the five slots and never an id; each slot returns the stored bytes with `nosniff` · customer media: storage unavailable 503, flag off 404, no bucket 503, non-member 404 · tampered bytes refused · in-use asset cannot be removed (409), unused one is removed and its bytes deleted · a removed stamp image drops both stamp slots. Decompression risk is bounded by header-validated dimension caps per kind (stamp ≤512², logo ≤1024, background ≤2048) and the byte caps above; the API never decodes pixels. Real R2 and the deployed Worker are **not** exercised.

## 4. Card matrix (LP-01..LP-08)

| Type | Interface | Templates | States covered | Images | Stamps | QR | Notes |
|---|---|---|---|---|---|---|---|
| LP-01 | Stamp card | 5 | new, in progress, reward ready, redeemed | logo, background, product | custom pair + icon fallback | Show QR | banner + logo plate |
| LP-02 / LP-03 | Points | 5 | new, in progress, reward ready, redeemed-before | yes | n/a | Show QR | shared points card |
| LP-04 | Milestones | 5 | not started, partial, reward waiting, all | yes | n/a | Show QR | |
| LP-05 | Streak | 5 | start, running, reward waiting, completed | yes | n/a | Show QR | |
| LP-06 | Off-peak | 5 | active, reward waiting | yes | n/a | Show QR | no per-customer progress |
| LP-07 | Missions | 5 | none, partial, completed, reward waiting | yes | n/a | Show QR | |
| LP-08 | — | — | unavailable (`NEEDS_ITEM_LEVEL_EVIDENCE`), not selectable, reason shown | — | — | — | |

## 5. Eight-interface evidence (reconciled, not invented)

The authoritative "eight interfaces" are the eight programme types LP-01..LP-08 (`LOYALTY_PROGRAM_TYPES`; see `OD-37-LP01-CARD-TEMPLATES.md` reconciliation). Set: `docs/releases/od37-final-screenshots/` with `manifest.json` (92 images, 14 MB): the eight interfaces × English/Arabic × desktop (1280×800)/mobile (Pixel 7) × Day/Night = 64, logo consistency × 8, Show QR (valid ×8, expired-renewed, unavailable, unauthorized ×4 each). Each entry records interface name, fixture identity, programme type, template, language, viewport, theme, data source and commit SHA. **Data source for every image is a synthetic component fixture (static server-rendered markup, or a hydrated bundle with stubbed server actions). None is a deployed-environment screenshot.** Fixture captions inside Arabic pages that are hard-coded English (the "of 5 stamps" line of the image fixture) are fixture artefacts, not product strings.

Earlier per-block sets remain: `od37-lp01-`, `od37-points-`, `od37-milestone-streak-`, `od37-offpeak-missions-`, `od37-business-images-screenshots/`.

## 6. Owner visual acceptance checklist (NOT accepted — awaiting the Owner)

Tick only after viewing; nothing below is marked accepted by engineering.

- [ ] Card template appearance (five templates, all types)
- [ ] Business logo consistency (logo plate, long names, accent-matching logo)
- [ ] Background imagery
- [ ] Product imagery
- [ ] Custom stamp appearance (earned vs unearned; icon fallback)
- [ ] Customer QR placement and the Show QR dialog
- [ ] Reward-ready presentation
- [ ] Mobile layouts
- [ ] Arabic RTL
- [ ] Day / Night
- [ ] Designer usability (pickers, upload, preview, stamp pair hint)
- [ ] Customer card usability

## 7. How to re-run

```bash
cd apps/web
npx tsx e2e/components/interactive/build.mts          # bundles the hydrated Show QR fixture
npx vitest run --config vitest.components.config.ts   # regenerates ALL fixtures (re-run after any face change)
TENTASHIP_COMMIT=$(git rev-parse HEAD) TENTASHIP_SHOTS_DIR=/tmp/shots npx playwright test --config <local config using /opt/pw-browsers/chromium>
```

## 8. Not done / pending

Hosted CI on exact head SHAs (stacked PRs get no checks until retargeted; see `OD-37-PR-MERGE-AND-CI-PROCEDURE.md`) · real R2 and deployed-Worker acceptance · real-device QR scan · Owner visual acceptance · OD-38 execution (plan only: `OD-38-STAGING-RELEASE-PLAN.md`). Note: `OD-34-R2-MEDIA-STORAGE.md` still lists logo/stamp at 2 MB; this document supersedes it for card_logo and card_stamp.
