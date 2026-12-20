# B2B commercial network: execution tracker
Baseline: `a3fabb22ed852ce8818436a38dea282692a77033` (#788); existing B2B repair evidence: `B2B_PROD_REPAIR_EXECUTION_EVIDENCE_2026-12-05.md`. This file is not evidence of a release or production acceptance.

| Split 09 | Reconciled baseline / work remaining |
|---|---|
| B2B-01 | Participation, Owner terms receipts and authoritative verification exist. Draft terms do not authorize activation. Operational terms publication and tenant acceptance remain separate. |
| B2B-02 | BDPN published identity and directory exist. Commercial settings, explicit opt-in and structured listings are the extensions below. |
| B2B-03 | Partnership lifecycle and its 10/day, 14-day expiry and 30-day rejection cooldown exist. Recheck both plans on acceptance in Group 1; preserve exits. |
| B2B-04 | Business-wide role boundaries and platform moderation exist. Recheck extension-specific reporting and moderation in Group 5. No production grants here. |
| B2B-05 | Commercial overview and navigation now use authoritative participation, verification, plan, listings, partnerships and inquiry counts. |
| B2B-06 | Existing partnership messages and generic in-app notifications. Group 1 restricts private history; commercial inquiries/inbox remain. |
| B2B-07 | Consent-based research and nonbinding proposals use the existing infrastructure; disposable acceptance verifies proposal acceptance and rejects financial commitments. No identifiable cross-business data or unapproved aggregates. |
| B2B-08 | Nonfinancial partner marketing preference exists; delivery remains disabled. No credit transfers, custody, billing or settlement approved by this directive. |
| Extensions | Reconciled state |
|---|---|
| B2B-EXT-01 | Explicit commercial discoverability and BDPN settings implemented in #792; no separate business identity. |
| B2B-EXT-02 | Structured supply and procurement taxonomy implemented in #792. |
| B2B-EXT-03 | Draft, review, publish, withdraw and archive implemented in #792. |
| B2B-EXT-04 | Catalogue search, filters and paid/free projections implemented in #792. |
| B2B-EXT-05 | Per-field consent and revocable, paid contact reads implemented in Group 3; EXT-05A landed in Group 1. |
| B2B-EXT-06 | Pre-partnership inquiries, reply, closure and safe notice events implemented in Group 3. |
| B2B-EXT-07 | Consolidated inquiry and partnership inbox with read receipts implemented in Group 3. |
| B2B-EXT-08 | Inquiry reporting and business blocking implemented in Group 3; human appeal procedures and operational review separate. |
| B2B-EXT-09 | Group 1 implements fail-closed paid history, both-party access, and Growth upgrade affordance. Local/hosted/operational results are separate. |
| B2B-EXT-10 | Integrated acceptance, local and CircleCI evidence (2026-12-20): five API suites on real Postgres through the real services, 18 cases (`b2b-ext-10-journey`, `-entitlement-matrix`, `-data-safety`): full opt-in, review, discovery, inquiry, inbox, contact consent, report, close and block journey; plan, trial and role matrix with downgrade exits; suspended and deleted businesses, immutable audit and messages, payload leakage. Browser acceptance (`ux-acceptance/b2b-network.spec.ts`, Chromium, real local stack with the catalogue and inquiry controls on locally only): hub, catalogue and inquiries at seven widths, light and dark, and ar/de/fr/es, 66 measurements, no overflow, overlap, raw key, duplicate back control or wrong direction. NOT covered: populated browser states (a verified, enrolled, paid business cannot be created through sign-up), Firefox/WebKit, a physical installed PWA, hosted GitHub CI, any shared-database migration, deployment or activation. B2B-EXT-10-F1 (thread read returned the counterparty's internal business id) CLOSED by B2B-EXT-11A: the read now returns `sender: 'own' \| 'peer'`. B2B-EXT-10-F2 (intermittent `appeal-access` unit test) CLOSED by 11B (async timeout window). B2B-EXT-10-F3 (populated browser states, Firefox/WebKit) CLOSED by 11C: a real signed-up owner made verified, enrolled and Growth-entitled through the real services shows published, pending, rejected and draft listings, discovery, an inquiry thread, a consented contact card and platform moderation in Chromium, Firefox and WebKit, with layout, dark mode, ar RTL, axe A/AA and PWA manifest checks passing locally. Remaining, not covered: an installed standalone PWA window and native install prompt (cannot be driven headlessly), hosted browser CI, staging operational acceptance (B2B-EXT-12 found migrations 0150-0152 already applied on staging and production, but the staging permission catalogue lacks the B2B keys and the 1000-1003 code is not deployed; see `B2B_EXT_12_STAGING_READINESS.md`), and activation. |

Group 2: 27 disposable PostgreSQL cases passed after migration replay, 148 B2B/migration tests passed, and 159 web/i18n tests passed. Browser acceptance, hosted CI, merges, deployment and activation are separate. Enable the new catalogue control only after applying the separately authorized migration and validating the explicit opt-in transition.

Group 3: migration 0151 adds explicitly consented commercial contacts to the BDPN extension. Migration 0152 extends shared B2B message and read-receipt storage to cover one of a partnership or an inquiry; it preserves existing partnership rows and checks scopes in PostgreSQL. New inquiry capabilities stay off unless `B2B_INQUIRIES_ENABLED=true`; the catalogue and commercial contact surfaces need `B2B_CATALOGUE_ENABLED=true`. Neither was activated. Inquiries use the existing ten-new-requests-per-business-local-day ceiling without changing partnership counters; they never create a partnership.

Group 4: original relationship and research services remain in place, with an authoritative workspace overview and explicit catalogue, enquiry, research and settings navigation. No partner-credit or campaign activation. Group 5: see [release sequence and acceptance](B2B_COMMERCIAL_RELEASE_SEQUENCE.md) for verified production permission evidence, genuine prerequisites and separation of states.
