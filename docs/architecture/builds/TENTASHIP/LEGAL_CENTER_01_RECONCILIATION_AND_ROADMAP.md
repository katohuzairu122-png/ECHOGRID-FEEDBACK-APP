# LEGAL-CENTER-01 — reconciliation, roadmap and release gates

Status: roadmap approved by directive (Owner, 2026-12-10). Nothing here publishes, approves, merges or deploys anything. Legal texts are under independent lawyer review and every draft stays NOT LEGALLY APPROVED.

## Purpose and scope
A public Legal Center for 14 documents, a controlled document lifecycle (DRAFT → IN_REVIEW → APPROVED → PUBLISHED → SUPERSEDED), version-bound acceptance and withdrawal records, a preferences page, and contextual legal links. Scope is the technical system only; no legal wording is written, edited or approved here.

## Reconciliation: what already exists (verified in the repository on 2026-12-10)
| Area | Existing | Decision |
|---|---|---|
| Public pages | `/terms`, `/privacy`, `/cookies`, `/refunds` (`apps/web/src/app/*/page.tsx`): short hard-coded generic text, one `LegalPage` shell with a fixed "Effective 30 September 2026" date and a footer nav | Keep working untouched until a published version exists for a slug; the Legal Center will read governed versions and fall back to the static page. No silent replacement. |
| Footer and links | `AppFooter`, signup forms link `/terms` and `/privacy` | Reuse; extend in the web block |
| Consent ledger | `consent_grants` (purposes: join_loyalty, marketing, survey_participation, settlement_access, contact_sharing, community_membership; `consent_version`, status, metadata), consent routes and withdrawal service, onboarding events (0083, 0084, 0086) | Reuse as the acceptance ledger. Extend purposes by migration only where a record type truly does not fit; never create a second ledger. |
| Community terms | `community_terms_publications` + `community_terms_current`, a terms authority with content and manifest hashes, a publisher trigger and advisory lock, consent bound to publication id, manifest hash and artifact hash; drafts in `docs/legal/community/drafts` (en/fr/es/ar), unapproved and empty in production | Unchanged. The Legal Center may later feed this mechanism only through its existing publisher path. If no approved publication exists the joining interface stays unavailable. |
| Tentaship drafts | `docs/legal/tentaship/drafts` (participation, marketing consent, privacy supplement, sponsor, free route; en/fr/es/ar) and `B2B_PARTICIPATION_TERMS_DRAFT_v0.1.md` | Source material for the lawyers; not imported as effective text |
| Platform authority | Code-owned platform permissions held only by the platform `admin` role (pattern: `network-permissions.ts`; publishing needs two distinct admins) | Reuse the pattern for `legal:*` authorities; no RBAC seed migration |
| Document governance | none for general legal documents | NEW (block 01A) |
| Public Legal Center, admin UI, global acceptance records, programme consent display, preferences page | none | NEW (blocks 01B onward) |

## Roadmap (one authorized block at a time; each ends with a report and a stop)
| Block | Scope | Needs |
|---|---|---|
| 01A | Governance data model and API: documents, versions per language and jurisdiction, lifecycle, immutable published versions, audit events, `legal:*` authorities with two-person publication, public read of PUBLISHED only | Migration 0155 (not applied to any shared database) |
| 01B | Public Legal Center: `/legal` index and the 14 document pages, navigation, version and dates, honest "not yet published" status, version-matched downloads, footer links | 01A |
| 01C | Platform legal administration UI | 01A |
| 01D | Global acceptance at registration: separate Terms acknowledgement and Privacy presentation, unchecked optional marketing, server-enforced version-specific record, re-acceptance on material change | 01A, 01B |
| 01E | Programme-specific loyalty consent display and record (business identity, programme, rules, expiry, terms version) | 01D |
| 01F | Community joining bridged to a published Community Terms version; accurate unavailable status when none | 01A; existing community authority |
| 01G | Business SaaS agreement and B2B participation acceptance, kept separate | 01A |
| 01H | Preferences and privacy page (promotional, channels, discoverability, tracking, withdrawal) | 01D |
| 01I | i18n, translation approval status per language, governing-version notice, contextual links in registration, loyalty, Community, surveys, B2B | 01B |
| 01J | Browser acceptance (desktop, mobile, RTL, Night), hosted CI, production readiness checklist | all |

## Release gates (unchanged by this work)
No merge without the Owner. No shared migration, deployment or activation without the Owner's explicit instruction. No unapproved document published; no approval recorded for anyone but the actual approver; no Community activation on draft terms; no change to existing production acceptance records.

## Lawyer-dependent fields (cannot be completed by engineering)
Approved text of each document, reviewer name and approval reference, effective dates, jurisdiction variants, approved translations per language, the Community open points D1 to D5, retention periods for consent evidence, and which changes count as material.
