# PCC-01 — Platform Control Console: authority map and capability matrix

Status: implemented as the foundation of PCC-01–03 (registry, grouped navigation, department workspaces). Source of truth in code: `apps/web/src/lib/platform-console.ts`. Evidence of every row below is the route mount list in `apps/api/src/index.ts` (`/platform/*`) and the pages under `apps/web/src/app/platform`, inspected on main `e851ffde`.

## Principles (decisions, binding for PCC-04 onward)

1. The ten departments are a presentation and authority-mapping layer over the existing platform API and data. No parallel application, no new data owner.
2. The registry never grants access. Every workspace keeps its own server-side `requirePlatformRole` check; the registry mirrors those roles and is covered by a test that it never widens them.
3. Only real backend data is shown. No dashboard statistic is rendered without an endpoint behind it (the Command Centre statistics need a new summary endpoint: PCC-04).
4. Tenant and privacy limits are unchanged: platform staff do not get private communications, credentials or business-controlled loyalty balances (OPS-COR-01D rule).
5. Sensitive operations reuse the existing audit log and GOV-ENG governance cases; new operations must write to them.
6. Roles today are `support`, `billing`, `admin`. Granular administrative permissions (PCC-12) extend, and do not replace, them.

## Capability matrix

Legend: **E** existing workspace (UI + API), **P** partial (API only, or UI covers part), **M** missing.

| Department | Capability | State | Evidence (API / page) |
|---|---|---|---|
| Command Centre | Landing, department directory | E (this batch) | `/platform`, `/platform/departments/[id]` |
| Command Centre | Real platform statistics, action centre | E (PCC-04) | `GET /platform/command-centre/summary` (counts only, role-scoped); alerts/incident feed remain M (PCC-13) |
| Participants | Business directory, status | E | `/platform/businesses`, `platform/business-directory.routes.ts` |
| Participants | Business verification | E | `/platform/business-verifications` |
| Participants | Customer moderation history integrity (hash chain, append-only guard, verifier) | P (PCC-18) | migration 0175, `GET /platform/customers/:id/history-integrity`, indicator on the customer detail page; migration not applied to shared databases |
| Participants | Customer directory, detail, sanctions, account reports | P | `platform/customer-directory.routes.ts` (list/detail/sanctions/reports queue); no UI for report review, memberships, referrals, appeals, language (OPS-COR-01D / PCC-05) |
| Participants | Business closure, profile moderation, orphan settlement | P | `business-closure`, `business-profiles`, `orphan-settlements` routes; no console UI |
| Network | B2B network, participations, partnerships, catalogue | E | `/platform/business-network` |
| Network | Loyalty points, B2B and feature-control overview | P (PCC-07, API; UI held) | `GET /platform/command-centre/loyalty` |
| Network | Tentaship Shuffle, Drops, Badges, shuffle-drop link | P | `/platform/tentaship` (Shuffle only); drops, badges, shuffle-drops API only, all behind `TENTASHIP_*` controls |
| Publishing | Network moderation, drafts, history, access, reports, appeals | E | `/platform/network-moderation/*` |
| Publishing | Publishing, customer post and media, report and delegation counts | P (PCC-08, API merged-ready; UI held) | `GET /platform/command-centre/publishing` |
| Publishing | Customer community posts and media moderation | P | `/platform/community-posts`, `/platform/community-media` API only |
| Publishing | Owner delegation of official publishing | P | `network_publishing_delegations`; no console UI |
| Commercial | Plan and subscription counts by status and plan | P (PCC-09, API; UI held) | `GET /platform/command-centre/commercial` |
| Commercial | Billing plans, subscriptions | E | `/platform/billing`, `/platform/billing/plans` |
| Governance | Legal documents and versions | E | `/platform/legal` |
| Governance | Case, override and sanction counts | P (PCC-10) | `GET /platform/command-centre/governance`, page `/platform/enforcement` |
| Governance | GOV-ENG cases, evidence, overrides, signals | P | `/platform/governance` API only; no UI |
| Governance | Community point rules, ledger, adjustments, pilot | P | `/platform/community-point-*`, `/platform/community-pilot` API only |
| Communications | Support case, appeal counts and messaging limits | P (PCC-11) | `GET /platform/command-centre/communications`, page `/platform/communications` |
| Communications | Quality & Feedback: report queue, detail, audited lifecycle (QUALITY-01 batch 2); support and admin; reporter shown by role only | Full workspace, listed only while `QUALITY_REPORTS_ENABLED` is "true" | `/platform/quality-reports`, pages `/platform/quality`, `/platform/quality/[id]` |
| Communications | Translation governance: readiness of the 12 drafted languages (class from recorded evidence, revision, open corrections and text reports) and the correction workflow (I18N-GOV-02E/02F); support and admin, approval and release administrator only | Full workspace, listed only while `TRANSLATION_GOVERNANCE_ENABLED` is "true" | `/platform/translation-governance`, pages `/platform/translation`, `/platform/translation/[id]` |
| Communications | Support cases, appeals | P | `/platform/support` (control `GOV_ENG_SUPPORT_WEB_ENABLED`, off), `support/appeals` |
| Communications | Messaging policy | P | `/platform/messaging-policy` API only |
| Access & Security | Audit log | E | `/platform/audit-log` |
| Access & Security | Staff counts by role, owner designation fact, audit activity | P (PCC-12) | `GET /platform/command-centre/access`, page `/platform/access` |
| Access & Security | Staff accounts, granular RBAC, sessions | M | only the three platform roles exist; needs the Owner's permission-model decision (PCC-12 remainder) |
| System Operations | Environment, release, failed and stalled jobs (read-only) | P (PCC-13) | `GET /platform/command-centre/operations`, page `/platform/operations` |
| System Operations | Health, incidents, deploy state | P | `/platform/ops` (test alert only); no UI (PCC-13) |
| Configuration | Feature controls as deployed (read-only) | P (PCC-14) | `GET /platform/command-centre/configuration`, page `/platform/configuration` |
| Configuration | Runtime configuration management | M | configuration is `wrangler.toml` vars changed by governed deploys; a runtime store with approval and audit is PCC-14 |

## Department to workspace mapping implemented now

Command Centre: `/platform` · Participants: businesses, customers, business-verifications · Network: business-network, tentaship · Publishing: network-moderation · Commercial: billing · Governance: legal · Communications: support (control-gated) · Access: audit-log · System Operations and Configuration: no workspace yet (the department page says so; nothing is faked).

## Dependencies for the next batches

- PCC-04: summary endpoint with real counts (customers, businesses, open reports, pending approvals), tested for tenant isolation.
- PCC-05 (includes OPS-COR-01D): customer workspace over the existing customer routes plus a tamper-evident action history. A migration is likely; it needs Owner approval before any shared-database apply.
- PCC-10: UI over `/platform/governance` (existing service, no new data).
- PCC-12/14: need an Owner decision on the permission model and on which configuration keys are runtime-changeable.
