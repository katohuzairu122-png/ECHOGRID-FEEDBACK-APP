# LEGAL-CENTER-01G — Business Services Agreement acceptance and B2B terms status

Status: implemented, tested; not CI verified; not merged. Nothing here publishes legal text, activates a gate, applies a migration or touches any existing acceptance record.

## Reconciliation (what already exists, unchanged)
- Business sign-up (staff account) keeps its existing Terms/Privacy checkbox; that is not touched.
- B2B participation already has its own authority: `b2b_terms_versions` (one `active` row), `b2b_terms_documents`, acceptance receipts and the `b2b:manage` permission. It fails closed without an active version. 01G does not write to it.
- `consent_grants` is customer-level; a business is not a customer, so Business Services Agreement acceptance does NOT go there.

## Design: three separate things
| Concern | Record | Where |
|---|---|---|
| Customer Terms / Privacy | `consent_grants` (01D) | customer registration |
| **Business Services Agreement** (new) | `business_agreement_acceptances` (migration 0157) | business creation |
| B2B participation terms | existing `b2b_terms_acceptance_receipts` | unchanged; 01G adds a read-only status only |

### Business Services Agreement
- Gate `BUSINESS_AGREEMENT_ENABLED` (off unless exactly `true`; not in `wrangler.toml`; needs migration 0157, NOT applied to any shared database).
- Inert unless the gate is on AND a GLOBAL `business-services-agreement` version is published (requested language, else English). Gate off or nothing published: business creation behaves exactly as before and records nothing.
- Server enforced, before any write: no acceptance -> 422 `BUSINESS_AGREEMENT_REQUIRED`; unknown, draft, unpublished, wrong-document or superseded-for-a-new-form version -> 409 `BUSINESS_AGREEMENT_STALE`.
- The row stores the exact version id, version number, language, content digest, accepting user and time. If the version was superseded while the form was open, the version the owner actually saw is what is recorded. Idempotent per business and version; a creation replay records nothing twice.
- Businesses created before activation are not retroactively required to accept (re-acceptance is a later, Owner-decided step).
- Public `GET /public/legal/business-agreement-requirement?locale=` (`no-store`). Web: an unchecked required checkbox on the create-business form, linked to the exact version; absent when the API reports inactive or fails.

### B2B terms status (read-only)
- Public `GET /public/legal/b2b-terms-status` (`no-store`): `no_published_terms` | `awaiting_b2b_activation` | `available` (`identical` | `different` | `not_in_legal_center`). English only (the B2B terms are one text). Exposes no digest or id.
- A Legal Center publication does not activate B2B terms. Shown on `/dashboard/network` and `/legal/b2b-participation-terms`, with no acceptance control.

## Verification
- API integration `business-agreement` 10/10 (gate off inert; required refusal writes nothing; exact version/digest/acceptor recorded and replay idempotent; unknown/draft/wrong-document refused; superseded handling; language fallback; no `consent_grants`/B2B receipt writes; B2B bridge awaiting/identical/different/read-only). Re-run on a reused database: 10/10.
- Web: 9 new tests; full web unit 283 files / 2414 tests; API unit 5497/5498 with the one failure being the migration-journal test that reads the COMMITTED journal (it passes once 0157 is committed; re-verified below); `tsc` and ESLint clean; i18n gate 1442/1442.

## Open items (Owner / legal)
- Applying 0157, setting `BUSINESS_AGREEMENT_ENABLED`, publishing the Business Services Agreement and activating B2B terms are Owner decisions.
- Wording of the labels is product copy awaiting legal review; the 12 offline drafts are unapproved.
- Staff-signup acceptance record and re-acceptance for existing businesses are not part of this block.
