# Project instructions (authoritative, repository root)

This file records standing project rules. It does not replace the architecture documents under `docs/architecture/`, which remain authoritative for their own areas (frozen specifications, authorization model, migration governance in `docs/MIGRATION-GOVERNANCE.md`).

## Brand: Echo Grid -> Tentaship

Tentaship is the complete and indivisible successor brand name of Echo Grid.

The standalone Tenta naming convention has been abandoned.

Approved feature names are Tentaship Badges, Tentaship Shuffle and Tentaship Drops.

All new development must use the approved Tentaship naming convention.

The existing Echo Grid graphical logo, colour palette, typography and design system are protected brand assets.

The transition is a naming migration only.

Existing infrastructure, identifiers, legal references, compatibility contracts and historical evidence must remain intact.

Full naming migration is reserved for BRAND-01 and requires separate authorization.

Continue the existing development roadmap without restarting completed work.

Details, protected identifiers and the registered workstreams: `docs/architecture/builds/TENTASHIP/TENTASHIP_00_BRAND_POLICY_AND_ROADMAP.md`.

## Unified publishing (MEDIA-01)

Official, business and customer publishing share one content, screening and moderation foundation with separate publisher identities. Official direct publication (Owner decision D1, resolved and mandatory; MEDIA-01-RBAC-01) belongs ONLY to the verified platform owner (the open row of `platform_owner_designations`, written only by the migrator runbook) and to explicitly Owner-delegated publishers (`network_publishing_delegations`). The administrator role, moderation, support, billing and technical access never confer it; `network:delegate_publisher` is the owner's alone and is never delegable. Authority is re-resolved from the database on every request and again under row locks at publication, needs a screening PASS and the append-only evidence enforced by database triggers, and stays closed behind its own control `NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED`; the independent two-approver path remains for everything else. Details and open Owner decisions: `docs/architecture/builds/TENTASHIP/MEDIA_01_UNIFIED_PUBLISHING_AMENDMENT.md`.

## Platform Control Console (PCC)

The Platform Console is organised into ten departments (`apps/web/src/lib/platform-console.ts`), a presentation layer over the existing platform API. The registry never grants access: every workspace keeps its own server-side role check. Only real backend data is shown. Capability matrix and dependencies: `docs/architecture/builds/TENTASHIP/PCC_01_CAPABILITY_MATRIX.md`. OPS-COR-01D (customer management) is delivered as PCC-05. The overview routes under `/platform/command-centre/*` are read-only, counts only, with an explicit role row in the authorization matrix test; validation record: `docs/architecture/builds/TENTASHIP/PCC_16_RELEASE_VALIDATION.md`.

## Master Development Override (TENTASHIP-OD-MASTER-01)

The Owner's Master Development Override is recorded in `docs/architecture/builds/TENTASHIP/TENTASHIP_OD_MASTER_01_MASTER_DEVELOPMENT_OVERRIDE.md`. It supersedes intermediate approval requirements and development-stage activation holds (including "The Owner merges pull requests" below, for validated development pull requests) for the programme it describes. It does NOT authorize public customer onboarding, real financial activity or external publication: the only remaining general approval is the Owner's final public-release signature. Authentication, tenant isolation, privacy, financial integrity and auditability stay intact, and tests are never disabled to obtain green checks.

Register reconciliation (every unresolved item classified with evidence; nothing removed): `docs/architecture/builds/TENTASHIP/MASTER_10_GOVERNANCE_RECONCILIATION.md`.

## Interface design system (GLOBAL-UX-02)

The shared design system in `docs/architecture/builds/TENTASHIP/GLOBAL_UX_02_DESIGN_SYSTEM.md` is the authoritative interface standard. New or changed UI must reuse the shared components (`components/ds`, `components/workspace`, `components/ui`) and the `--ds-*` tokens; must not add page-specific design systems, a second navigation architecture or oversized layouts without a recorded justification; must meet responsive acceptance (no overflow or overlapping controls at 320-1920 px, light and dark, long labels, RTL), accessibility and role-specific composition (server-side authorization stays authoritative). A figure that cannot be read is shown as unavailable, never as zero. Intentional exceptions are recorded in `GLOBAL_UX_02_ROUTE_ADOPTION_REGISTER.md`.

## Contextual navigation (GLOBAL-UX-02-OD-03)

Permanent requirement: the standard header contains only an icon-only back arrow (non-root pages), the route-derived page or workspace title and contextual action icons. Business names, identity eyebrows, Business Console buttons, standalone language/theme selectors, text Back rows and logo repetition do not belong there; identity, secondary destinations, language, theme, Legal Center, Support and sign-out live in the permission-filtered Menu (same registry, no unauthorized or duplicate destinations). Role-specific bottom navigation is preserved. Details: `GLOBAL_UX_02_DESIGN_SYSTEM.md` section 6.3.

## Community hub navigation (COMMUNITY-HUB-UX-02)

The business Community hub (`/dashboard/community/*`) shows only the platform title "Tentaship Loyalty" in the standard header (no logo repetition) and five icon-only section links, rendered by the one shared `CommunityTabs` component: Community (conversation bubbles), Participation (handshake), My Posts (document with pen), Insights (bar chart), Notices (bell), from `components/brand/icons/community-icons.tsx`. On phones they are five equal grid cells on one line (no wrap, clip or scroll at 320-430 px), each at least 44 px tall, with the active section named once below the row; from `sm` up the name sits beside each icon. Every cell is a direct link to its own route (UWS-05: START is the icon with its accessible name and tooltip, no input or review stage because nothing is submitted, EXECUTE is the navigation itself, FINISH is the destination page with `aria-current`), so there is no intermediate screen. Routes, permissions and the server-side gate (`communityHubGate`) are unchanged.

## Survey format engine (SURVEY-01)

Surveys are one engine with seven independent formats (multiple choice, yes/no, rating scale, open-ended, checklist, visual reaction, ranking), one primary format per survey. Format logic (config schemas, config-to-question compilation, the single answer validator and the analytics adapters) lives in `packages/shared-types/src/survey-formats.ts`; the server derives engine questions from a validated configuration and never trusts client-chosen question types. Legacy surveys (no format) keep working. Aggregate analytics never carry respondent text (`survey:responses:view` only), cashiers have no survey access, and the block grants no loyalty points, publishes nothing to Community and sends no notification. Register, migration 0195 gate and deferred items: `docs/architecture/builds/TENTASHIP/SURVEY_01_MODULAR_ENGINE.md`.

## Tentaship Starter Loyalty (D12)

Owner decision D12 (resolved): the starter programme earns 1 point per currency unit and offers a reward at 100 points; reward type and value are the merchant's; every parameter is editable before activation; creating a programme is free; the issuing merchant funds 100% of rewards; points have no automatic cash value and no cross-business redemption rights; activation requires explicit merchant acceptance of the approved wording (`STARTER_COST_ACCEPTANCE_WORDING`, shown verbatim, never translated or paraphrased; estimates are labelled as estimates, not platform charges). Built on the existing spend-and-earn programme (LP-03) and reward services through `POST /loyalty/starter`; unfinished work stays an inactive draft; activation stays Owner-only. Merchant loyalty points stay separate from Community Points, Tentaship takes on no payment obligation, and Tentaship Digital Commerce stays separate. Details: `GUIDED-UX-01A/OWNER_DECISION_REGISTER.md` (D12).

Starter set-up continuation (D12-MASTER-R01): the flow runs in one window per decision (dialog on desktop, bottom sheet on phones) with an identity step (business-derived programme name, logo through the existing asset service, three colours with contrast checks, live "Powered by Tentaship" card). The exact stage and identity choices persist in `loyalty_starter_drafts` (migration 0212, file only until the Owner applies it); a resume never duplicates a draft. Transitions and combinations are pure assessments only: single active programme stays, no automatic conversion. Referral, Cashback, Subscription and Coalition stay gated architecture. Details: `docs/architecture/builds/TENTASHIP/D12_MASTER_R01_TRANSITIONS_AND_FAMILIES.md`.

Consolidated completion (D12-MASTER-R02A-H): business-level colours (PROF-01, migration 0213 columns), runtimes for Referral, Cashback, Subscription and Coalition, each behind its own control (`REFERRAL_LOYALTY_ENABLED`, `CASHBACK_LOYALTY_ENABLED`, `SUBSCRIPTION_LOYALTY_ENABLED`, `COALITION_LOYALTY_ENABLED`) and Owner activation with the exact merchant-funding acceptance. No money moves: cashback is non-withdrawable store credit, subscriptions use a synthetic payment adapter only, coalition cross-business redemption and settlement have no code path. Programme transitions use the single Owner-only runtime described below (the parallel service was removed; migration 0214 drops its unused table). Details and gates: `docs/architecture/builds/TENTASHIP/D12_MASTER_R02_FAMILY_RUNTIMES.md`.


## Universal Five-Step Workflow Standard (UWS-05)

Owner standard (TSL-B2B-RECON-03, 2027-01-02). Every operational workflow, button and form in the product follows five stages, combined on one screen where that is logical and never padded with extra screens:

1. START: a clear entry with its purpose and the permission it needs (unavailable controls explain why, never silently absent or dead).
2. INPUT: only the information the operation needs, validated on the server, with preserved values on error.
3. REVIEW: what will happen before it happens; a destructive or irreversible action asks for confirmation (`SubmitButton` `confirmMessage`).
4. EXECUTE: one submission only. Submit controls use `components/ui/submit-button.tsx` (disabled and busy while running); the server action stays the authority and uses idempotency where the API supports it.
5. FINISH and RETURN or REDIRECT: an explicit success or failure state and a defined destination (the screen that now shows the result, or the screen the person came from). No dead ends.

New or changed buttons and workflows must state their five stages in the PR, and the compliance register is `docs/architecture/builds/TENTASHIP/TSL_B2B_RECON_03_RECONCILIATION_REGISTER.md` (B2B) and `FOLLOW_UP_SCHEDULE.md`.

## Business Network workspace (TSL-UX-B2B-R01A, merged)

Eight independent routes under `/dashboard/network` (Discover is the entry), a persistent layout with a desktop contextual panel and a two-level header drawer, driven by `apps/web/src/lib/network-navigation.ts` (presentation only; every route keeps its own server-side checks). Existing services are reused; do not build a second catalogue, inquiry, partnership, notification, verification or participation mechanism. Status register and gates: `docs/architecture/builds/TENTASHIP/TSL_B2B_RECON_03_RECONCILIATION_REGISTER.md`.

## Standing release rules

- The Owner merges pull requests. Do not merge.
- Production or staging deployment, shared-database migration and feature activation require the Owner's explicit instruction.
- New randomized-reward, badge and sponsored-drop functionality is disabled by default behind its own independent controls (`TENTASHIP_BADGES_ENABLED`, `TENTASHIP_SHUFFLE_ENABLED`, `TENTASHIP_DROPS_ENABLED` as proposed; never `NETWORK_FEED_ENABLED`).

## Design and follow-up register

Record every new design, directive or requirement the Owner gives in `docs/architecture/builds/TENTASHIP/FOLLOW_UP_SCHEDULE.md` (design register and ordered schedule) in the same session, starting from the present state of development. Keep its status words strict: implemented, tested, CI verified, merged, deployed, activated, accepted.

Transition runtime (D12-MASTER-R02): an Owner-only, executable programme transition exists on top of the ordinary activation (`POST /loyalty/programmes/:id/transition/preview` and `/transition`). It needs the previewed impact digest, an explicit acknowledgement and an idempotency key, runs in one transaction under the business lock and never converts, erases or re-prices balances, earned rewards or history. A cross-family switch with outstanding obligations stays refused until the Owner authorises a conversion policy; the Starter cost-acceptance gate cannot be bypassed. No migration. Details and the open items: `docs/architecture/builds/TENTASHIP/D12_MASTER_R02_TRANSITION_RUNTIME.md`.


Transition reconciliation (D12-TRANSITION-RECONCILIATION-R01, completed by D12-TRANSITION-FINAL-R02): there is exactly ONE executable transition mechanism, the Owner-only runtime above. It is dark behind `LOYALTY_TRANSITIONS_ENABLED` and reconciles the merchant's liabilities inside its transaction, rolling back on any change. Execution needs a genuine second factor: a staff TOTP authenticator (RFC 6238; secret sealed with AES-GCM under the `MFA_ENCRYPTION_KEY` secret, replay-protected, locked after 5 failures; migration 0215, file only) plus the password, yielding a one-time proof (`X-Mfa-Proof`, 2 minutes) bound to user, business, action and the exact previewed digest and spent inside the transition's own transaction. Without the key or an enrolled factor it fails closed. Once the control is open the plain programme activation can no longer replace an active programme. The Owner interface lives in the programme workspace (`transition-flow.tsx`: review, acknowledgement, set-up, verification, confirmation, history). No family control is declared in `wrangler.toml`. The transition control is declared `true` in `[env.staging.vars]` ONLY (Owner instruction 2026-12-28, to try the flow end to end); the default and production environments keep it closed, and nothing else may be enabled without the Owner's separate instruction. Details: `docs/architecture/builds/TENTASHIP/D12_MASTER_R02_TRANSITION_RUNTIME.md`.

Authenticator recovery (D12-PRODUCTION-READINESS-R01): a lost staff authenticator is recovered only through the four-proof flow (password, verified mailbox, an independent approver with their own second factor or the migrator break-glass runbook for a sole administrator, and a 24-hour cooling-off); there is no password-only or single-administrator reset. Migration 0216 is file only until the Owner applies it. The production `MFA_ENCRYPTION_KEY` is created and set by the Owner alone (never reuse staging's). Production deployment and transition activation remain unauthorised. Details: `docs/architecture/builds/TENTASHIP/D12_MFA_RECOVERY_AND_PRODUCTION_KEY_RUNBOOK.md`, `D12_PRODUCTION_READINESS_R01.md`.
