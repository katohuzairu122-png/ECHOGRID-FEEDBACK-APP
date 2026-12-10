# LEGAL-CENTER-01C: Platform Legal Administration Console

Status: implemented; verified locally and in a browser against the real API and a disposable database. CI, merge and deployment are tracked in the PR and `FOLLOW_UP_SCHEDULE.md`. No real legal text is published and no migration is added (0155 is reused; it is not applied to any shared database).

## Purpose and scope
An internal console, inside the Platform Admin Console, for the fourteen fixed legal documents of LC-01A. It authors, reviews, approves and publishes versions through the LC-01A API. It does not recreate the governance schema, the public API or the public Legal Center.

## Routes (web, platform admin only)
| Route | Purpose |
|---|---|
| `/platform/legal` | Registry of the 14 documents; newest version per language and jurisdiction with its status |
| `/platform/legal/[slug]` | All versions of one document; create a draft |
| `/platform/legal/versions/[id]` | Editor and preview (author, draft), review / approval / translation / publication panels, approval record, append-only audit history |

Navigation entry "Legal administration" (`platform.nav.legalAdmin`) appears for the platform `admin` role only.

## API additions (read-only, additive, `legal:author`)
- `GET /platform/legal/documents`: registry, every version of every document without body text.
- `GET /platform/legal/versions/:id` now also returns the document `slug` (so the console can label a version it only knows by id).
No other API or database change.

## Rules
- Lifecycle `DRAFT → IN_REVIEW → APPROVED → PUBLISHED → SUPERSEDED`. The console offers only the valid next actions for the signed-in administrator (`planActions`); the API and the database triggers remain authoritative and refuse everything else.
- Separation of duties: the author edits and submits; a different administrator approves or returns; a different administrator than the author publishes. The author never approves their own translation.
- A translation is shown separately: governing-language document, draft translation, translation under review, approved translation, published translation. It cannot publish without its own recorded approval. Nothing is generated or approved automatically.
- Review reference: the API keeps ONE optional free-text reference (200 characters). The console composes reviewer or firm, reference, jurisdiction reviewed, version, review date and a qualification note into it; a reviewer who is not verified is marked "[unverified]". An internal approval is always presented as "not proof of independent legal-counsel review". No credentials, signatures or approvals are invented.
- Editor: title, version, language, jurisdiction, governing language, plain text, live preview using the same plain-text model as the public Legal Center (never HTML), validation messages, unsaved-change protection (`beforeunload`). The effective date is set at publication (the API has no draft effective date).
- Publication: needs an approved version, an administrator other than the author, a valid calendar date, a deliberate confirmation naming the exact document, language, jurisdiction and version, and (when no external reference is recorded) an acknowledgement. The server re-validates all of it.
- Preview and version pages state when content is unpublished.
- The console never calls any public or consent code; existing consent behaviour is untouched.

## Verification
- API route integration test on a real PostgreSQL (`legal-admin-routes.integration.test.ts`): role denial (unauthenticated, support, billing, non-platform), registry, full lifecycle through HTTP with exact audit trail, separation of duties, invalid transitions, immutability, supersession and unchanged history, translation approval, return with reason, one open version rule, drafts absent from the public API.
- Web unit and component tests: access control, action planning, review-reference composition, server-action validation and API delegation, editor preview and unsaved-change protection, approval and publication panels.
- Browser (Chromium, Playwright) against the real API (`wrangler dev --local`) and a disposable local database, with synthetic text: 68 checks, including two administrators, real login, Day/Night contrast, 375px mobile and Arabic RTL.

## Lawyer-dependent and outstanding
- All 14 legal texts, effective dates, jurisdictions, translation approvals and the legal contact.
- The single 200-character review reference is tight for six facts. A structured review record (or a longer column) would be an additive migration and needs an explicit decision.
- Platform admin console strings are English (as for network moderation); only the nav label is localized.
- Not performed: axe audit, keyboard-only and screen-reader testing, a deployed-environment run.

## Remaining blocks
LC-01D to LC-01J, each needing separate authorization.
