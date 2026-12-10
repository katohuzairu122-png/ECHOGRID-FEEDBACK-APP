# LEGAL-CENTER-01H — Privacy and Consent Preferences (customer account)

Status: implemented; tested locally (see Verification); not CI verified; not merged; not deployed; not activated. Nothing here publishes legal text, applies a migration to a shared database, activates a legal acceptance gate or modifies any historical consent record.

## Reconciliation (what already exists, unchanged)
| Concern | Authority (unchanged) | 01H treatment |
|---|---|---|
| Terms / Privacy acknowledgment | `consent_grants` (`terms_acceptance`, `privacy_notice_presented`); revoke already returns 409 `CONSENT_NOT_WITHDRAWABLE` | shown as read-only evidence, **no control** |
| Platform promotional messages | `consent_grants` purpose `platform_marketing` | grant / withdraw here |
| Business marketing (per business and channel) | `consent_grants` purpose `marketing`; `CommunicationService` | listed and withdrawable only while `COMMUNICATIONS_ENABLED` is true; otherwise "not available yet". Granting stays in the business context |
| Loyalty membership | `consent_grants` `join_loyalty` via `/consents/:id/revoke` | existing withdrawal, behind an explicit confirmation that says the membership ends |
| Community visibility | `community_customer_profiles.discoverable` | **hide only** here; making a profile visible stays in the Community profile form |
| Community membership | `community_membership` consent | link to the existing Community page; not duplicated |
| Notifications (transactional) | `notification_preferences` | untouched; not presented as consent |
| Account deletion | `customer_deletion_requests` (30-day restore) | link to the existing flow |
| Cookies | Cookie Policy: essential cookies only, no optional tracking | stated plainly; **no toggles** (nothing optional exists to control) |

No second consent ledger. The only new table is `privacy_rights_requests` (migration 0158), an intake record for manual-handling rights requests.

## Interfaces
Gate `PRIVACY_CENTER_ENABLED` (API and web; exactly `true`, else the API answers a generic 404 before authentication and the web keeps the original Privacy tab). Not in `wrangler.toml`. Requires migration 0158, NOT applied to any shared database.

| Route (customer-authenticated, per-customer rate limit) | Behaviour |
|---|---|
| `GET /privacy-center` | closed-DTO overview: required evidence, platform marketing state, business marketing, Community visibility, loyalty memberships, own requests, history |
| `PUT /privacy-center/preferences/platform-marketing` `{desired, expected}` | per-customer advisory lock; 409 `PREFERENCE_STALE` if the state differs from `expected`; a re-grant inserts a NEW row; a withdrawal revokes the active row; a repeat is idempotent and never reactivates |
| `POST /privacy-center/preferences/community-discoverability/withdraw` `{expected}` | withdraw only; 404 without a profile; 409 if stale |
| `POST /privacy-center/requests` `{kind, details?, locale}` | kinds access / correction / portability / objection / restriction; 409 `PRIVACY_REQUEST_OPEN` for a duplicate open request; returns a reference `PRV-XXXXXXXXXXXX` |
| `POST /privacy-center/requests/:ref/cancel` | only the owner's `received` request |

## Enforcement
- Identity comes only from the session; no endpoint accepts a customer id. Cross-account references return the same 404 as a missing one.
- Strict bodies; the web never sends a customer id; required acknowledgments have no mutation path.
- Stale writes are refused (`expected`), duplicate open requests are refused by a unique partial index and the service, concurrent calls are serialized by the advisory lock.
- Withdrawal is never reversed by the system: only an explicit new grant creates a new record; existing records are never deleted or edited apart from the `revoked_at` stamp.
- History is a closed DTO: purpose, status, document version, date. No metadata, idempotency key, resource id or other customer's data.
- The page reports success only after the API confirms; a manual request is shown as "received", never as completed.

## Design decisions
- Rights pathways: access, correction, portability, objection and restriction are manual intake only (there is no operator console or fulfilment workflow in this block). Correction also links to the profile editor; deletion reuses the existing flow. Withdrawal is the immediate controls above.
- `privacy_requests` (migration 0086) is erasure-only (`kind='erasure'` check), so it was not widened.
- Translations: en/fr/es/ar under `legal.privacyCenter` (92 keys). The repository's i18n gate requires complete 12-locale offline drafts for every English key, so 01H adds AI-assisted drafts for hi, ur, fil, bn, sw, lg, tr, de, pt, ru, id and zh-Hans (`localization-drafts/batch-2-claude/batches/b6f.json`; none approved, none published or selectable, native/legal review pending). Non-English pages carry a visible notice that the wording is not legally reviewed; English governs. No translation is treated as approved legal language.

## Verification
See the completion report for the exact commands and results.

## Open items (Owner / legal)
- Applying 0158, setting `PRIVACY_CENTER_ENABLED`, and merging are Owner decisions.
- A platform-side queue, privacy operator role and response deadlines for rights requests; wording review of all labels (product copy, unapproved by legal).
- If optional tracking or research participation is ever introduced, each needs its own purpose, consent record and enforcement point; none is simulated here.
- `CommunicationService.grantConsent` is a non-atomic check-then-insert (pre-existing; not changed).
