# LEGAL-CENTER-01E — Programme-specific loyalty consent disclosure

Status: implemented, tested, browser acceptance run locally; not CI verified; not merged. No legal text is written, edited or approved here, and nothing is published, deployed or activated.

## Purpose and scope
When a customer joins one business's loyalty programme, show — and record — exactly which business, which programme (type and version, including any expiry) and which published Terms and Privacy versions they reviewed. It extends the existing `join_loyalty` consent; it does not replace its wording, its `consentVersion` (`v1`) or any existing record. Business (staff) sign-up and Community joining are separate blocks (LC-01G, LC-01F).

## Design
| Item | Decision |
|---|---|
| Ledger | The EXISTING `consent_grants` row for `join_loyalty`. The disclosure rides in `metadata.disclosure`. No new table, no migration, no change to `consentVersion`. |
| What is disclosed | Business identity; the ACTIVE programme from its immutable version row (type, version, public terms via `programmeCardView`, stamp expiry when it is a stamp programme); the published GLOBAL Terms and Privacy versions (requested locale, else English) with links to the exact version pages. |
| What is not claimed | No wording of our own: the programme line reuses the public-profile summaries; a business with no active programme says so; with nothing published, no terms are claimed. |
| Pinning | A SHA-256 digest over the business id, programme id + version + configuration and the Terms/Privacy version ids. The join recorded `{digest, programmeId, programmeType, programmeVersion, termsVersionId, privacyVersionId, locale}`. |
| Enforcement | Gate `LOYALTY_JOIN_DISCLOSURE_ENABLED` (API, off unless exactly `true`; not in `wrangler.toml`). While on, a join without the digest is `422 JOIN_DISCLOSURE_REQUIRED`; a digest that no longer matches (new programme version, new Terms) is `409 JOIN_DISCLOSURE_STALE`. Both are raised before anything is written. Off: byte-for-byte the previous behaviour. |
| Access | `POST /customer-memberships/disclosure` (customer-authenticated) names the business only through a QR token or an invitation token, so a programme the business has not made public is not readable by business id. |
| Join paths | QR join and assisted/owner invitation join (both flow through `CustomerMembershipService.join`). The unused `JoinQrMembership` component is untouched. |
| Existing records | An already-active join consent is never modified; a repeat join writes nothing new. |
| Material change | Not classified (lawyer decision, LC-LAWYER): any newly published Terms or a new programme version simply makes a shown disclosure stale. |

## Components
API: `legal/loyalty-join-disclosure.service.ts`; wiring in `customer-relationships/customer-membership.{service,routes}.ts`; `config/env.ts`; request schemas in `packages/shared-types/src/customer-relationships.ts`.
Web: `lib/legal/join-disclosure.ts` (server loader), `components/legal-center/join-disclosure-card.tsx`, the QR page/panel and the invitation page/panel, `joinLoyaltyAction` / `enrollFromQrAction` / `joinAssistedAction`, `messages/{en,fr,es,ar}/legal.json` (`joinDisclosure`), 12-locale offline drafts `b6c.json`.

## Verification (actual)
- API: real-Postgres integration `loyalty-join-disclosure.integration.test.ts` 7/7 (run twice); existing join consent, concurrency and membership-lifecycle integration 32/32; full API unit suite 386 files / 5498 tests; `tsc` clean.
- Web: full unit suite 281 files / 2410 tests; `tsc` clean; i18n gate complete (1439/1439 keys drafted for the 12 locales).
- Browser (local, Chromium, REAL API via `wrangler dev --local`, `next dev`, disposable Postgres, SYNTHETIC documents; QR join path): 13/13 pass. Gate on: the card names the business, programme and Terms/Privacy versions with links to the exact versions; Join stays disabled until the existing consent box is ticked; the grant records `v1` plus the programme, digest and Terms version; a business with no programme says so; a Terms version published while the screen was open is refused, nothing recorded, the screen reloads to the new version and the next join records it; mobile 390px Night (no overflow) and Arabic RTL. Gate off: no card and the join is unchanged with no disclosure recorded.
- Not browser-tested: the cashier-assisted invitation screen (covered by component and action unit tests; same service path). The confirmation link came from temporary console-mailer logging (reverted, never committed); no real email was sent.
- Coupling: the Terms/Privacy part of the disclosure appears only while the LC-01D gate (`LEGAL_ACCEPTANCE_ENABLED`) is also on and both documents are published; otherwise no terms are claimed.

## Risks and open items
- Needs the Owner's decision to set `LOYALTY_JOIN_DISCLOSURE_ENABLED` and `LEGAL_ACCEPTANCE_ENABLED`; both stay off.
- Reward names shown on the card are display data and are not part of the digest.
- Lawyers decide what counts as a material change and the retention of consent evidence.
- Depends on LC-01D (PR #842) being merged for the Terms/Privacy versions; stacked on its branch.

## Changelog
- 01E: first implementation (this document).
