# B2B-ACTIVATION-01 — Business Network diagnosis, fixes and controlled activation sequence

Owner instruction 2026-12-15 ("Fix the failed and conflicted pr and then proceed with these", TENTASHIP B2B-ACTIVATION-01, 01A–01K). Final objective: make the Tentaship Business Network operational, not merely visible. This register records what was found, what this change implements, what it does not do, and the exact Owner-gated sequence that takes the network live. Status words follow `FOLLOW_UP_SCHEDULE.md` strictly.

## 01A — Production diagnosis (read-only)

Evidence: SELECT-only queries against the production Neon branch (`br-blue-paper-atrcoge1`) on 2026-12-15, plus static reading of `main` at `6784c2c`. The production web and API hosts were not reachable from the build environment (proxy 403), and Neon request logs returned no rows, so the single failing HTTP request behind the amber banner could not be observed directly; the root causes below come from the data and the code paths.

| Area | Finding | Root cause |
|---|---|---|
| Migrations | 175 applied = 175 in the repository (latest 0174). | None. Schema is current. |
| Permission catalogue | 41 permissions incl. `b2b:view`, `b2b:manage`, `b2b:message`; Owner/Admin hold all, Manager holds the B2B keys. Runtime role is the database owner (no grant or RLS gap). | None. |
| Terms lifecycle | `b2b_terms_versions` 0, `b2b_terms_documents` 0, acceptance receipts 0, participations 0. | No terms were ever drafted, reviewed or activated. **And** no API or console existed to activate an approved version: approval wrote an event, but the only path from approved to active was raw SQL (tests did exactly that). The release sequence document wrongly assumed an existing activation step. |
| Enrollment | No PCC screen listed businesses waiting for enrollment; the enroll API needed an acceptance reference and consenting user id that no screen surfaced. | Missing platform workflow. |
| Verification infrastructure | `business_verifications` 0 rows. Every business reads as `unverified`; every gated read answers 403 `B2B_VERIFICATION_REQUIRED`. | No business has submitted verification yet (the workflow exists). |
| Public profiles | 3 active businesses; one profile unpublished, two with no profile row. | Prerequisite not done by businesses. |
| Commercial entitlement | All 3 businesses on plan `business`, active. | None (entitlement would pass once enrolled). |
| Feature controls | `B2B_CATALOGUE_ENABLED` and `B2B_INQUIRIES_ENABLED` absent from `apps/api/wrangler.toml` (off). `B2B_RESEARCH_PUBLICATION_ENABLED="true"` in production and staging (OD-38), but publication still fails closed because `B2B_RESEARCH_MIN_GROUP_SIZE` and `B2B_RESEARCH_DISCLOSURE_POLICY_VERSION` are not set. | Owner decisions pending; no config changed here. |
| Discovery | Category filter fed only by the directory response, which is empty before enrollment; labelled "Category ID" in all four languages; country was a raw two-letter code box. 7 active `business_categories` (restaurant, cafe, bakery, fast food, catering, salon, hotel) are a consumer taxonomy, too narrow for supplier and raw-material discovery. | UI defect plus a taxonomy decision for the Owner. |
| Workspace messaging | One generic amber banner for any failed read; refused or failed reads rendered as "Nothing to show yet"; three literal U+FFFD characters and a hard-coded English "unread". | UI defects. |

## What this change implements (01B–01I)

| Block | Implemented | Not done here (reason) |
|---|---|---|
| 01B terms | `docs/legal/tentaship/B2B_PARTICIPATION_TERMS_DRAFT_v0.2.md`: complete provisions (eligibility, verification, discovery, partnerships, commercial access, confidentiality, messaging, data protection, retention, moderation, research, withdrawal and suspension, liability and disputes, changes) with 10 open Owner/counsel decisions. | Not entered into the platform, not submitted, reviewed, approved or activated: those are Owner and legal steps. |
| 01B/01I activation step | `POST /platform/b2b/terms/:version/activate` (`b2b:manage`): requires an approved, unrejected draft, the restated SHA-256 digest and the current active version restated (`supersedesVersion`), retires the previous version and activates the new one in one transaction, audited `b2b.terms_retired` / `b2b.terms_activated`. Returns 404 `B2B_TERMS_ACTIVATION_DISABLED` unless `B2B_TERMS_ACTIVATION_ENABLED="true"`. `GET /platform/b2b/terms/controls` tells the console whether it is on. | Control not set in any wrangler.toml (feature activation needs the Owner). |
| 01I PCC | `/platform/business-network/terms` (draft, submit, independent review, digest-confirmed activation; author shown as "you" or "another administrator") and `/platform/business-network/enrollments` (acceptances from the last 24 hours with verification state; Enroll only for verified businesses, otherwise a link to the verification queue). Linked from the Business Network oversight page. | — |
| 01C verification | Workspace readiness step links to the existing business verification flow and names the state (start, in review, needs attention). Enrollment refuses unverified businesses (unchanged S9 rule). | No automatic verification, by design. |
| 01D enrollment | `GET /b2b/overview` now returns `terms {active, version, acceptedCurrent, awaitingEnrollment}`; the workspace shows a readiness checklist (terms published, verification, public profile, acceptance, enrollment, optional plan) with the actor and next action for each step. The accept form is hidden while an acceptance awaits enrollment. `GET /platform/b2b/enrollments/pending` feeds the PCC queue. | — |
| 01E discovery | `GET /b2b/categories` (authoritative active category list, readable before enrollment); directory and catalogue filters use it and read "Business category"; country is a searchable list of 249 ISO countries named in the reader's language (`Intl.DisplayNames`). | New category taxonomy (needs an Owner decision and a migration). |
| 01F partnerships | Existing limits, expiry and cooldowns unchanged. Each section (directory, incoming, outgoing, partnerships, notifications) now says why it has no data and what to do. | Messaging and inquiry features stay behind the existing catalogue/inquiry controls. |
| 01G research | No change: voluntary, separate consent; publication stays fail-closed without group size and disclosure policy; financial transfers and partner campaigns untouched and off. | — |
| 01H interface | The banner names exactly which sections failed; refused reads show the reason (participation, verification, plan) with a link; failed reads show a retry; all copy in en/fr/es/ar (draft locales fall back to English for the new keys); mobile layout and Day/Night classes follow existing panels. | — |

## 01J — Operational acceptance with two synthetic businesses

Implemented as `apps/api/test/integration/b2b-activation.integration.test.ts` (real HTTP, real PostgreSQL in CI): two disposable businesses and two platform administrators; draft, submit, self-review refused, independent approval, activation refused while the control is off, wrong digest and wrong supersede refused, activation with audit, both businesses accept, both appear in the enrollment queue as unverified, enrollment refused before verification, verification, enrollment of both, queue drained, overview shows participation active. The synthetic version is retired after the run.

Staging acceptance with the same two-business journey is **not run**: it needs this change deployed to staging and the activation control turned on there, both Owner-authorized steps.

## 01K — Controlled activation sequence (each step needs the Owner's explicit instruction where marked)

1. **Owner:** merge this PR after exact-head CI is green (Owner merges).
2. **Owner:** authorize the staging deployment of `main`; set `B2B_TERMS_ACTIVATION_ENABLED="true"` in the staging `[env.staging.vars]` only.
3. Staging acceptance: two synthetic businesses run the 01J journey through the screens (PCC terms, verification, acceptance, enrollment queue, directory, partnership request, message). Record evidence; retire the synthetic terms version afterwards.
4. **Owner and counsel:** close the 10 open decisions in the v0.2 draft and approve the final English text (and decide on translations).
5. A platform administrator enters the approved text as a production draft and submits it; a **different** administrator reviews and approves it in PCC (no activation yet).
6. **Owner:** authorize the production deployment and setting `B2B_TERMS_ACTIVATION_ENABLED="true"` in production.
7. An administrator activates the approved version in PCC, restating the digest. Verify one active row and the `b2b.terms_activated` audit entry (read-only query).
8. Businesses submit verification; platform staff review it in the existing verification queue (never automatic).
9. Each verified business publishes its profile and an owner or manager accepts the terms; an administrator enrolls it from the enrollment queue within 24 hours of acceptance.
10. **Owner (separate decisions):** turn on `B2B_CATALOGUE_ENABLED` and `B2B_INQUIRIES_ENABLED`; decide the B2B category taxonomy (migration through the existing approval gate); set research group size and disclosure policy only if research publication should open.
11. Production acceptance with real participating businesses; record evidence; turn `B2B_TERMS_ACTIVATION_ENABLED` back off between term versions if the Owner prefers the step closed when unused.

Kept off throughout: billing changes, financial transfers, restricted research publication, partner campaigns.

## Rollback

- Activation control: remove the variable (the route returns 404; nothing else changes).
- A wrongly activated version: activate a corrected approved version with `supersedesVersion` naming the wrong one (it is retired; history stays append-only). Enrollments keep the version they accepted.
- UI and new read routes are additive; reverting the PR restores the previous behaviour.
