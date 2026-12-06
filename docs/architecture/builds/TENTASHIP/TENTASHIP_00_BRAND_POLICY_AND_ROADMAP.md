# TENTASHIP-00 — Incremental brand policy, workstream registration and decisions

Status: REGISTERED (documentation only). Baseline: main `1af1d5b` (BCOMM-01 merged). Authority: Owner directives "Incremental Brand Transition", "Brand Identity Preservation" and "Brand Correction, Owner Rulings and Development Continuation" (2026-11-25; the last supersedes the earlier "Tenta" naming). No code, schema, infrastructure, domain or legal-entity change is made by this document.

## 1. Brand policy

- **Tentaship is one complete, indivisible brand** (Owner ruling 2026-11-25). The standalone "Tenta" prefix and any "Ship" product identity were proposed and are **abandoned**; they must not appear in new content, feature names or control names. Naming transition only: Echo Grid / EchoGrid -> Tentaship, echogrid -> tentaship, applied to **brand references only** (not technical terms, internal identifiers or compatibility contracts).
- **Approved feature names:** Tentaship Badges, Tentaship Shuffle, Tentaship Drops. Roadmap identifiers (TB, TSH, TDP, BRAND) are internal and keep their short form.
- New or substantively modified user-facing content uses **Tentaship** and the feature names **Tentaship Badges, Tentaship Shuffle, Tentaship Drops**. No repository-wide replacement; unrelated files are not touched for naming.
- **Protected visual identity** (no change under this directive or BRAND-01): logo symbol, colour palette and design tokens (`apps/web/src/app/globals.css`), typography, iconography, component styling, spacing, navigation patterns, animations, illustrations, public assets. New features inherit the existing design system.
- **Protected infrastructure and identifiers**: repository name/ownership, production and staging domains (incl. echo-grid.uk), Worker/Pages identifiers, Hyperdrive, Neon projects, schemas and identifiers, API routes/contracts, auth/session/cookies, env vars and secrets, OAuth, storage namespaces, webhooks, payment configuration, customer/business IDs, historical migrations, audit logs, consent records, legal entity (INFINICUS LLC), existing customer loyalty entitlements.
- Not assumed: that the Tentaship domain, trademark or entity registration is secured.
- Existing Echo Grid strings (about 75 web/API source files) stay until BRAND-01 is authorized. Legal text, consent records and historical evidence keep their original wording permanently.
- Directive reconciliation: the first directive names BRAND-01 "Full Brand Migration"; the later directive supersedes it as "Controlled Naming Migration" (naming only, logo/palette/design system preserved). This registry uses the later title.

## 2. Existing roadmap state (verified against main, not against historical reports)

- Merged: CUST-DEL-01/02 (deletion request and restore), COMMUNITY-FINAL-READINESS records, CF-READINESS-2 pilot control (migration 0090), CASHIER-CRED-01, BCOMM-01 (business Community hub, Community-first homepage).
- Still open (not started here): CUST-DEL-03 and BIZ-CLOSE-01 (start only on instruction); BCOMM-02..06 (proposed labels in BCOMM-01 doc); Owner-side items — legal/translation approvals, operators O-1..O-7, staging/production application of migrations 0088–0090, Cloudflare flag verification, cashier smoke test.
- Activation state: all Community controls remain off; nothing deployed or activated by this work.

## 3. Registered workstreams (identifiers reconciled: no collision with existing TB/TSH/TDP/BRAND ids)

| Id       | Scope                                                                                       | Depends on                                          |
| -------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| TB-01    | Community Points reconciliation, achievement architecture, migration design (see TB-01 doc) | none                                                |
| TB-02    | Verified achievement/milestone engine                                                       | TB-01, TSH-01                                       |
| TB-03    | Customer and business badge interfaces                                                      | TB-02                                               |
| TB-04    | Migration, compatibility, acceptance                                                        | TB-03                                               |
| TSH-01   | Qualification architecture and rule engine                                                  | TB-01                                               |
| TSH-02   | Referral attribution and fraud prevention                                                   | TSH-01                                              |
| TSH-03   | Campaign management, immutable rule versions, eligibility snapshots                         | TSH-01, TSH-02                                      |
| TSH-04   | Secure randomized allocation                                                                | TSH-03, TDP-02, Owner decisions D-3..D-5, legal L-1 |
| TSH-05   | Invitations and notifications                                                               | TSH-03                                              |
| TSH-06   | Customer and business Shuffle interfaces                                                    | TSH-04, TSH-05                                      |
| TSH-07   | Acquisition attribution and conversion analytics                                            | TSH-04, TDP-03                                      |
| TSH-08   | Governance, compliance, operational controls                                                | TSH-03                                              |
| TSH-09   | Independent end-to-end acceptance                                                           | all TSH, TDP                                        |
| TDP-01   | Sponsored product/service architecture                                                      | TB-01                                               |
| TDP-02   | Campaign inventory and sponsorship (atomic allocation)                                      | TDP-01, TSH-03                                      |
| TDP-03   | Collection and fulfillment verification                                                     | TDP-02                                              |
| TDP-04   | Sponsor analytics and acceptance                                                            | TDP-03, TSH-07                                      |
| BRAND-01 | Echo Grid -> Tentaship Controlled Naming Migration | Registered; backend execution remains unauthorized |
| BRAND-01A | Complete user-facing Tentaship transition (presentation only) | Owner authorized 2026-12-06; see [boundary and audit](BRAND_01A_FRONTEND_PRESENTATION.md) |

### Proposed order and consolidation (to avoid fragmentation)

1. **TB-01 + TSH-01 + TDP-01 as one architecture block** (design, no schema): shared qualification model, badge ledger design, drop model. TB-01, TSH-01 and TDP-01 are delivered as design documents by this PR (`TB_01_*`, `TSH_01_TDP_01_*`).
2. TSH-02 (referral attribution, reuses business-scoped `loyalty_accounts.referred_by_customer_id`, customer identity and deletion guards).
3. TSH-03 + TSH-08 (campaigns, snapshots, governance) then TDP-02.
4. TB-02/TB-03/TB-04 may be consolidated into two blocks (engine, then interfaces + compatibility acceptance).
5. TSH-04 + TSH-05 + TSH-06, then TDP-03, TSH-07 + TDP-04, finally TSH-09.
   Mandatory unfinished work (Community readiness, deletion, cashier acceptance, security readiness) keeps priority over this order.

### Community placement (no duplicate top-level tabs)

COMMUNITY -> Feed, Tentaship Badges, Tentaship Shuffle, Tentaship Drops, Referrals, Membership, Notifications. Customer and business experiences stay separate (business hub today: Home / Participation / My Posts / Insights). Cashiers never inherit owner/manager permissions. Every new surface sits behind existing membership, consent, enrollment and restoration controls plus its own control.

### Independent feature controls (proposed names, verified NOT implemented in code/config on main; absent = off; exact "true" = on)

`TENTASHIP_BADGES_ENABLED`, `TENTASHIP_SHUFFLE_ENABLED`, `TENTASHIP_DROPS_ENABLED`; each campaign additionally has its own status. `NETWORK_FEED_ENABLED` is never reused. No participant may buy Shuffle entries, stake points or wager badges.

## 4. Owner rulings and unresolved decisions

Owner rulings (2026-11-25), recorded in full in TB-01 §6 and the TSH-01/TDP-01 design: **D-1** legacy Community Points preserved, never silently converted, read-only compatibility, retirement needs a separate approved policy; **D-2** Tentaship Badges use a separate append-only achievement ledger; **D-3** two disclosed campaign modes (A guaranteed, B limited), immutable after acceptance; **D-4** accurate allocation and odds disclosure, no misleading odds or animation; **D-5** reversals: recalculate before allocation, no silent revocation afterwards, no automatic debt; **D-6** campaign group size is configurable (minimum, maximum, windows, deadlines, closure, cancellation), never hardcoded.

Residual ambiguity: D-6 sets configurable _campaign_ sizes; the minimum group size for privacy-protecting _aggregate analytics_ (BCOMM-02) is a separate, still-unanswered decision.

Still unresolved (not marked complete): legal L-1 permitted jurisdictions; L-2 promotional competition / lottery / gambling classification (a free reward or free entry does not by itself settle it; purchase-based qualification needs a specific assessment); L-3 consumer protection; L-4 terms, age, free-entry alternative; L-5 privacy and marketing consent; L-6 tax and fulfillment. Operational: fraud ownership and thresholds, dispute authority, fulfillment SLAs, suspension and reward-cancellation authority, sponsorship obligations, Tentaship domain status, trademark clearance, legal entity naming status.

## 5. Brand-name hygiene check for this block

New content in this block (this document, TB-01 doc, CLAUDE.md) uses Tentaship terminology; no existing source, asset, token, route, schema or config file is modified.

## 6. Incremental product enhancement rulings (Owner, 2026-12-03)

Registered workstreams (source: nine-item reconnaissance report of 2026-12-03). All are separate from BRAND-01; none renames an identifier.

| Ruling | Scope | Status (see completion report) |
|---|---|---|
| NAV-D01 | Dedicated Business Profile outside Settings (`/dashboard/profile`), reusing the existing business record, profile form and settings write path | Implemented, locally verified |
| NAV-D02 | Dedicated Menu destination replacing "More"; Messages pinned to the mobile bar when permitted | Implemented, locally verified |
| NAV-D03 | Persistent Console button (header) plus Menu entry; platform admins to `/platform`, business staff to the business console; cashiers get neither | Implemented, locally verified |
| NAV-D04 | Reusable top-of-page back navigation, parent-route fallback, RTL arrow mirroring (dashboard and platform workspaces) | Implemented, locally verified |
| TZ-D01 | Reusable searchable IANA time-zone selector (business settings, branches) | Implemented, locally verified |
| BILL-D01 | Feedback-response metering removed from billing presentation; loyalty-oriented plan copy; prices, credits and catalogue unchanged; `/billing/usage` API retained for compatibility | Implemented (presentation); API contract retirement needs a later decision |
| MSG-D01 | Business-initiated conversations with eligible loyal customers: contact policy (membership, `join_loyalty` consent, status), per-staff rate limit, audit, picker | Implemented, locally verified |
| CASH-D01 | Cashier creation inside Loyalty (`/dashboard/loyalty/cashiers`, same engine) and a next-step prompt after branch creation | Implemented, locally verified |
| I18N-D01 | Twelve approved additional languages (sw, lg, pt, de, it, hi, ur, tl, tr, zh, ha, yo) | Partially implemented: roadmap, RTL list and publication gate only; no language published. Runbook: `I18N_D01_LOCALE_PUBLICATION_RUNBOOK.md` |

Unselected decisions remain unapproved. Not authorised and not done: merge, deployment, shared-database migration, feature activation, pricing change, new paid provider, BRAND-01.

### Landing page (LP) rulings, 2026-12-03/04

- LP-02..LP-06 and LP-08 implemented additively on the existing landing page (locally verified). Support channels render as non-link placeholders until `SUPPORT_*_URL` values are supplied.
- **LP-07 (rewards discovery): deferred by Owner ruling (option 1).** No public rewards API exists and none is added; the journey and labelled demo wallet explain rewards. An opt-in public rewards endpoint (per-business publish switch) remains an unapproved option.

## 7. LP — Incremental live landing page enhancement (Owner directive 2026-12-03)

**REGISTERED / OWNER-APPROVED DIRECTION.** See [binding LP owner directive](TENTASHIP_LP_OWNER_DIRECTIVE_2026-12-03.md). Extend the existing public website; no rebuild or parallel application. The recording PR does not implement or authorize release.

| Id | Scope |
| --- | --- |
| LP-01 | Existing landing page reconciliation |
| LP-02 | Interactive hero |
| LP-03 | Live public business showcase |
| LP-04 | Business category discovery |
| LP-05 | Interactive earning and redemption education |
| LP-06 | Loyalty wallet demonstration |
| LP-07 | Public rewards discovery |
| LP-08 | Community presentation respecting flags |
| LP-09 | Business acquisition |
| LP-10 | Accessible interactive presentation |
| LP-11 | Responsive design, accessibility, theme and RTL |
| LP-12 | Functional browser acceptance and regression |

LP-01 precedes implementation; LP-12 verifies integrated changes. Other blocks may proceed independently where dependencies allow. Existing protected architecture, brand assets, public-data boundaries and release rules remain binding. Mandatory security and staging readiness work retains priority. No feature activation or BRAND-01 is implied.

## 8. Consolidated incremental development and commercial architecture directive (Owner, 2026-12-04)

Consolidates sections 6 and 7 and adds the commercial adjustment. It does not replace them and abandons no authorised requirement. Where it conflicts with earlier commercial positioning, **the public pricing presentation requirements are superseded** (COM-ACQ-01); existing financial contracts, approved prices, purchased credits and subscription obligations are **not** superseded (see `OWNER_DECISIONS_COMMERCIAL_2026-12-03.md` section 8 for the open commercial decisions).

Commercial direction: Echo Grid / Tentaship is a connected loyalty network; the strategic direction is to monetise approved customer acquisition services, not general platform access. Billing does not define the public product identity.

| Id | Scope | Classification | Status |
|---|---|---|---|
| LP-01 | Reconciliation matrix | ALREADY COMPLETE (this section and the completion report) | Done |
| LP-02, LP-04..LP-06, LP-08 | Hero, categories, journey, demo wallet, Community presentation | ALREADY COMPLETE (merged PR #756) | Retained |
| LP-03 | Showcase: name and category | RETAIN | Logos, public profiles and descriptions are BLOCKED BY APPROVED DEPENDENCY: `BusinessProfileService` (BDPN) has no routes or UI, the profile schema stores no media, and the public-field decision is open (commercial register A11). Nothing is exposed beyond name and category |
| LP-07 | Rewards discovery | BLOCKED BY OWNER DEFERRAL | Not implemented |
| LP-09 | Business acquisition section (`#for-businesses`) | EXTEND | Implemented (PR #757): operational value cards, existing-route CTAs, no pricing |
| LP-10, LP-11, LP-12 | Interactive presentation, responsive and accessibility, browser acceptance | VALIDATE | `e2e/landing-live.spec.ts` (15 checks: widths 360/768/1440, light and dark, RTL, language, reduced motion, touch targets, no-pricing, showcase states) |
| COM-ACQ-01 | Remove public subscription pricing, plan comparison, credit pricing, allowances | ADJUST | Done (PR #757): landing pricing section, pricing link, plan-count figure, plan wording in feature copy; regression tests. Legal pages (terms, refunds) keep their disclosures |
| COM-ACQ-02 | Reposition private billing around acquisition activity, credits, invoices, payments | ADJUST | Done (PR #757): Commercial activity card states plainly that no acquisition or credit data is shown (no such API exists); subscription, plans and portal unchanged |
| COM-ACQ-03 | General functionality versus paid acquisition services | RETAIN (no entitlement change) | Conflict recorded as commercial decisions A10 and D1-D3; entitlement middleware and subscriptions untouched |
| COM-ACQ-04 | Reuse existing acquisition, referral, campaign and attribution mechanisms | REUSE | Reconciliation only; no new engine |
| COM-ACQ-05 | Billing access control | RETAIN and TEST | API gates verified (authenticate, tenant, business-wide access, billing:view/manage); structural regression test added; existing cashier-scope and D-C1 matrices already deny cashiers |
| COM-ACQ-06 | Commercial acceptance | VALIDATE | Landing no-pricing tests, billing access test; no charge, credit or record is created or changed by this work |
| SUPPORT-01 | Support channels | ADJUST | Done (PR #757): unconfigured channels hidden; destinations remain Owner-supplied (A12) |
| LEGAL-01 | Legal document consistency | ADJUST (brand names only; INFINICUS LLC and consent evidence preserved) | Done in PR #756 |
| TZ-02 | Timezone selector expansion | ALREADY COMPLETE | The only timezone inputs are business settings and branches (both use the searchable selector). Campaigns, communications, analytics, automation and integrations consume the business timezone and have no input of their own; adding one would change scheduling semantics. DST scheduling test added |
| BILL-02 | Billing contract reconciliation | RETAIN | `/billing/usage` API and catalogue values retained; presentation no longer shows response metering; no limits invented |
| MSG-02 | Messaging governance | EXTEND (tests) | Start-conversation and picker routes added to the D-C1 authorization matrix (cashier and no-permission denial); policy, consent withdrawal, rate limit and duplicate reuse already unit-tested; 30 per hour recorded as unresolved (A8) |
| CASH-02 | Cashier onboarding acceptance | VALIDATE | Existing component tests for the next-step prompt; hosted browser specs create branches through the dialog. Branch QR, cashier credentials and customer QR remain separate; a QR scan never proves purchase |
| I18N-02 | Language expansion | BLOCKED BY APPROVED DEPENDENCY (translations, constraint migration, legal approval) | No language published |

Cross-references: CCP entitlement architecture (`OWNER_RULINGS_CCP_PHASE2_2026-12-03.md`, `OWNER_DECISIONS_COMMERCIAL_2026-12-03.md`), BILL-D01 (section 6), LP directive (`TENTASHIP_LP_OWNER_DIRECTIVE_2026-12-03.md`), localisation runbook (`I18N_D01_LOCALE_PUBLICATION_RUNBOOK.md`).


### 8.1 LP-VISUAL-01 (Owner visual correction)

Registered: existing landing page visual enhancement (presentation layer only). Status: IMPLEMENTED, validation pending Owner visual review.
Fidelity to the approved mockup is NOT claimed because the mockup and reference screenshots are unavailable to the session. Evidence and
asset register: `LP-VISUAL-01_EVIDENCE.md` and `evidence/LP-VISUAL-01/`. Public-pricing supersession (COM-ACQ-01) is unchanged.

## 9. Owner rulings of 2026-12-04 (A8, A11, A12, visual acceptance, commercial positioning)

Recorded on the Owner's instruction. Previous outstanding requirements are not discarded; this section only resolves A8, A11, A12.

| Ruling | Status | Notes |
|---|---|---|
| A8 messaging limit | **IMPLEMENTED (PR #757)** | 30 new conversations per staff identity per rolling hour retained as the default. New initiation only (an existing thread and replies are never counted). Platform-admin console route `GET/PUT /platform/messaging-policy` (admin only, reason required, audited with previous and new values; bounds 1-200). Staff identity counted by user id across every business; optional per-business aggregate ceiling (unset, no number invented) covers several staff identities. Consent, blocking, tenant isolation, staff authorisation and duplicate prevention unchanged. No charge. Migration `0133_platform_messaging_policy` authored, **NOT applied anywhere** (Owner instruction required); until applied the code default of 30 is used and nothing fails. |
| A11 public directory | **STAGED** | Extend BDPN (no second directory). See §9.1. |
| A12 support channels | **IMPLEMENTED earlier (SUPPORT-01)**; destinations awaited | Configuration-driven; unconfigured channels hidden; no placeholders. Supply the real URLs through the existing configuration; no code change needed. |
| Visual design acceptance | IMPLEMENTED (LP-VISUAL-01/02), fidelity NOT claimed | The approved mockup and the Nectar / PAYBACK / Blue Rewards / Scene+ / Flybuy / yuu screenshots have not been available to the session; side-by-side comparison happens when supplied. Visual acceptance is independent of CI. |
| Commercial positioning | RETAINED | No public billing, subscription, credit-price or general-feature payment marketing; private billing and financial architecture unchanged. |

### 9.1 A11 staging (reconciled against the repository)
Existing and reused: `BusinessProfileService` (draft, submit, platform review, publish, withdraw, republish, suspend), `business_public_profiles` and revisions
(translated name, summary, description; locations with country/city/region; website), the category taxonomy, the public directory route. Missing and therefore staged:
business-side and platform-review routes (no routes existed), public read model for published profiles, operating hours, social links, published contact,
logo and cover image (needs an authorised media store: the CONT-20 R2 asset store is deliberately unprovisioned), published loyalty programmes, verification status (needs a defined source of truth).
