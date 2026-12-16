# PCC-18B — Owner decision register (D-1 to D-5)

Purpose: one instrument for the five open Owner decisions. Scope: the Platform Control Console only. Nothing here is approved, built or activated by this document. Recommendations are not authorization; an existing explicit Owner approval stays authoritative. States: PROPOSED, APPROVED, CONDITIONALLY_APPROVED, REJECTED, DEFERRED.

Sources: `PCC_17_CONSOLIDATED_VALIDATION.md` section 9, `ACCESS_MODEL_01_DESIGN.md` (D3 and its 2026-11-13 amendment), `FOLLOW_UP_SCHEDULE.md`, `CLAUDE.md`, the code in `apps/api/src/platform/` and `apps/api/src/middleware`.

Naming note: the PR titled PCC-18 (customer history integrity, migration 0175) is the D-1 option A item the Owner chose ("PCC-05 within D3 (A)"). The Owner's PCC-18A to 18E programme is the work described in the directive of 2026-12-15.

## Summary

| ID | Subject | State | Blocks |
|---|---|---|---|
| D-1 | PCC-05 access-management scope | CONDITIONALLY_APPROVED: option A (inside D3) approved by the Owner; B and C not approved | staff-account administration is under D-2 |
| D-2 | Permission architecture | APPROVED (Owner, 2026-12-15, option B as proposed in the directive) | implemented as PCC-18C, see below |
| D-3 | Runtime configuration authority | CONDITIONALLY_APPROVED (Owner, 2026-12-15: the mechanism and the classes; no key has been named for runtime change) | PCC-18D built with an EMPTY write allow-list; the Owner must name keys before any runtime write exists |
| D-4 | OPS-COR-01C publisher language | PROPOSED (official composer done) | business/customer composers |
| D-5 | E-series follow-ups | PROPOSED, per item below | per item |

## D-1 PCC-05 access-management capabilities

- Authoritative source: ACCESS_MODEL_01 D3 (amended 2026-11-13); PCC_17 D-1; Owner answer "PCC-05 within D3 (A)".
- Current implementation (verified in code): masked customer directory, detail, sanctions, account-report queue, Command Centre counts; tamper-evident customer action history (PCC-18 PR, migration 0175, not merged, not applied to any shared database).
- Capability inventory the Owner asked about:

| Capability | State |
|---|---|
| Platform staff roles `support`, `billing`, `admin` | implemented (DB-checked per request) |
| Staff list and role counts | implemented, read-only (`/platform/access`) |
| Owner designation | implemented, written only by the migrator runbook; never delegable |
| Staff invitation, activation, suspension, termination | NOT implemented; needs D-2 |
| Role and permission assignment through the console | NOT implemented; needs D-2 |
| Session listing and revocation | NOT implemented as a staff console; session revocation exists for customers and signed actors |
| Access expiry | NOT implemented |
| Privilege-escalation prevention | holds today only because there is no write path; must be a tested rule of any write path |
| Admin audit history | implemented (`audit_log`, append-only) |
| Emergency revocation | break-glass is ruled in ACCESS_MODEL_01; no console action yet |
| Customer personal-data reveal, export | PROHIBITED by D3 |

- Options: A inside D3 (approved); B narrow audited reveal behind MFA and a recorded reason; C broad relaxation.
- Recommended: A (already approved). B only with a written reveal policy.
- Security: A adds no exposure. B and C need retention, access-review and breach-response rules.
- Financial: none. Operational: none for A.
- Dependencies: migration 0175 apply needs a separate Owner instruction naming the environment.
- Owner fields: decision __________ ; approver __________ ; date __________

## D-2 Permission architecture

- Authoritative source: PCC_17 D-2; `requirePlatformRole`; CLAUDE.md (administrator never confers official direct publishing).
- Current: three roles. Route use today: admin only 25 routes, support+admin 5, billing+admin 3, any staff role 16. Owner authority (`platform_owner_designations`, `network:delegate_publisher`) is separate. Domain permission modules exist (network, legal, community, B2B, business profile) and are the authoritative mechanisms to extend.
- Options: A keep three roles; B named permissions layered over the existing roles, granted only by the owner, re-read from the database on every request; C custom roles.
- Recommended: B. The ten responsibility domains in the directive are documentation labels mapped onto permissions, not new roles.

Proposed mapping (domains to existing roles plus proposed permissions; PROPOSED only):

| Domain | Base role | Proposed permission scope |
|---|---|---|
| Platform Owner | owner designation (not a role) | governance, delegation, configuration approval |
| Platform Administration | admin | operations, no publishing, no owner actions |
| Customer Support | support | masked customer directory, cases, no reveal |
| Business Support | support | business directory, business assistance |
| Billing | billing | plans, subscriptions, entitlements (no live commercial change without Owner) |
| Compliance, Moderation, Security, Technical Operations, Auditor | existing role plus named permission | read-only or moderation-only slices; Auditor read-only |

- Rules proposed for any write path: deny by default; grant only by the owner; no self-grant; each grant and revoke audited with actor, previous and new value, reason; revocation effective on the next request; concurrent grant changes protected by row locks or a version check; owner authority cannot be granted, removed or suspended through the console.
- Security: B needs a migration and a grant audit; C risks parallel authorization. Operational: onboarding and offboarding procedure. Financial: none.
- Dependencies: Owner approval of this matrix; migration approval (new tables for grants and staff status).
- Owner fields: decision __________ ; matrix approved Y/N ; approver __________ ; date __________

## D-3 Runtime configuration authority

- Authoritative source: PCC_17 D-3; CLAUDE.md release rules.
- Current: configuration is read-only in the console; flags change only by governed deployment. Inventory of controls referenced in the API source (count of references, 2026-12-15): 40 or more `*_ENABLED` keys, among them CUSTOMER_EMAIL_AUTH_ENABLED, NETWORK_FEED_ENABLED, TENTASHIP_BADGES/SHUFFLE/DROPS_ENABLED, COMMUNICATIONS_ENABLED, KIOSK_ENABLED, PLATFORM_IMPERSONATION_ENABLED, ENTITLEMENT_ENFORCEMENT_ENABLED, NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED, B2B_RESEARCH_PUBLICATION_ENABLED, GOV_OPS_*_ENABLED, LOYALTY_*_ENABLED, COMMUNITY_*_ENABLED.
- Proposed classification (PROPOSED; every key not listed defaults to DEPLOYMENT_ONLY):

| Class | Keys |
|---|---|
| PROHIBITED_RUNTIME_WRITE | secrets, signing keys, database credentials, proof keys, anything not an `*_ENABLED` boolean |
| OWNER_APPROVAL_REQUIRED | NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED, NETWORK_FEED_ENABLED, TENTASHIP_BADGES/SHUFFLE/DROPS_ENABLED, ENTITLEMENT_ENFORCEMENT_ENABLED, PLATFORM_IMPERSONATION_ENABLED, B2B_RESEARCH_PUBLICATION_ENABLED, any money, moderation or publishing control |
| DEPLOYMENT_ONLY | GOV_OPS_*_ENABLED, LEGAL_ACCEPTANCE_ENABLED, privacy and recovery controls, migrations-dependent controls |
| RESTRICTED | community participation and communication toggles after D-2 |
| OPERATIONAL | none proposed until D-2 exists |
| READ_ONLY | all others, shown for monitoring |

- Options: A stay read-only; B allow-list with two-person approval and audit; C all `*_ENABLED` at runtime (not recommended for money, moderation or publishing).
- Recommended: A now; B for a short allow-list after D-2.
- Security: a runtime toggle is an activation path; it must be Owner-approved, audited (previous and new value, actor, time, reason, approval evidence), conflict-protected (version check) and must not bypass deploy or migration governance. Financial: entitlement controls change commercial behaviour, so they stay Owner-approval or deployment-only. Operational: needs a persisted registry table (migration).
- Owner fields: decision __________ ; allow-list approved Y/N ; approvers __________ ; date __________

## D-4 OPS-COR-01C publisher language

- Source: `FOLLOW_UP_SCHEDULE.md` row OPS-COR-01C (objective: default to the account language at registration, one post form, optional selector, RTL/LTR, content-language metadata, no mandatory translation).
- Completed: the official composer follows the explicit UI preference or the locale resolver, keeps an existing revision's language and allows a manual override. No extra content locales, no publishing permissions.
- Deferred (not evidenced as done): registration-time default; business and customer composers.
- Compatibility with PCC-18: no overlap (no migration, no console route).
- Options: A accept as is; B extend the same resolver to the business and customer composers.
- Recommended: B, small, no new permissions. Authorization needed: Owner instruction naming the composers.
- Owner fields: decision __________ ; composers __________ ; date __________

## D-5 Outstanding E-series follow-ups

Recovered from the schedule (OPS-COR-01E) and PCC_17 D-5. The schedule carries no further E-numbered rows; if the Owner holds others, supply them and they will be added here.

| Ref | Requirement | Current | Class |
|---|---|---|---|
| E-1 | Customer 403 sweep (read routes) | implemented, regression test, PR #902 merged | Completed |
| E-2 | Sweep of mutating routes | not done | Ready for implementation (read-only evidence, no production access) |
| E-3 | Live-account evidence | needs a production read | Owner decision required |
| E-4 | Cashier display-name edit and per-cashier history | not evidenced | Ready for implementation after D-2 for any permission change; otherwise Owner decision |
| E-5 | 24-hour edit window for customer posts (OPS-COR-01B covers business posts) | not done | Ready for implementation on Owner instruction |

Acceptance tests: E-2 a route-by-route sweep asserting only PHONE_VERIFICATION_REQUIRED and ACCOUNT_DELETION_PENDING refusals; E-5 edit allowed within 24 h and refused after, with audit. Nothing is silently closed.

## Order of work implied

1. Owner answers D-2, D-3 (and D-4, D-5 items) in the fields above.
2. PCC-18C then PCC-18D, each starting with a migration that the Owner approves before any shared-database apply.
3. Release instrument `TENTASHIP-PCC-FINAL-RELEASE-AUTHORIZATION.md` carries the final status.

## Resolution record, 2026-12-15 (Owner: "Approve D-2 and D-3")

- D-2 APPROVED as option B. Built as PCC-18C on branch `claude/pcc-18-governance`: migration 0176 (`platform_staff_grants`, append-only), catalogue `platform-permissions.ts` (eight named permissions over the three roles; the ten domains are labels), routes `/platform/staff` (directory, history, role, status, session revocation, grant, revoke grant). Rules enforced and tested: owner-only grants and role changes (re-resolved under row locks), no self change, owner protected, last-administrator guard, suspension open to administrators for non-admin staff only, immediate session revocation, reasons mandatory, audit of previous and new values. No existing route consumes a grant yet.
- Deferred inside D-2 (not built, no authority to invent): staff invitation and activation by email (needs an email and acceptance flow and your decision on the acceptance policy); access expiry for roles (grants can expire; roles cannot); a web workspace for staff and configuration (PCC-18C3, PCC-18D2: the API is ready; strings need the 16-locale batch).
- D-3 CONDITIONALLY_APPROVED. Built as PCC-18D: `config-registry.ts` classifies all 63 `*_ENABLED` controls the source reads (a drift test fails if a control is added without a class), `GET /platform/configuration` (admin, read-only state), `PUT /platform/configuration/:key` which refuses every change (`CONFIG_NOT_RUNTIME_WRITABLE`) and audits the attempt, because the allow-list is empty. To make any key writable the Owner names it; the persisted change history, approval and rollback tables will be added then, with their own migration.
- Migration 0176 is additive. It has NOT been applied to any shared database.
