# TENTASHIP — Platform Governance and Engineering Control Development Plan

| Field | Value |
| --- | --- |
| Programme | GOV-ENG |
| Company | INFINICUS LLC |
| Repository | katohuzairu122-png/ECHOGRID-FEEDBACK-APP |
| Date | 2026-12-13 |
| Owner directive | Establish the technical roots, separate administration and engineering, define support escalation and platform-wide rules; upload the Markdown development structure before implementation |
| Status | Proposed development plan; no runtime implementation or release authorization |
| Approach | Extend the existing architecture; no rebuild |

## 1. Mission

Create a secure, comprehensible control structure through which the Owner can govern Tentaship, administer the network, maintain its infrastructure, trace defects to their technical origin, delegate responsibilities and recover the platform independently of its public application.

The Engineering Control Centre (TECC) is a separate private technical control plane, not another unrestricted super-admin interface. Start with read-only inventory and diagnostics. Introduce privileged operations only through separately approved, narrowly scoped and audited workflows.

## 2. Existing foundation to reconcile

- Repository: GitHub source, branches, pull requests, workflows and release evidence.
- Runtime: Cloudflare Workers and Hyperdrive; verify actual production and staging topology and ownership.
- Data: Neon PostgreSQL and Drizzle migration history; verify branch identities, access roles and restoration coverage.
- Payments: Stripe and the existing private verification component; do not expose secrets or modify financial state.
- Application directories: apps/api, apps/web, apps/android-customer, apps/mail-receiver, apps/private-stripe-verifier.
- Existing contracts: CLAUDE.md, docs/ARCHITECTURE.md, docs/RELEASE-OWNERSHIP.md, docs/MIGRATION-GOVERNANCE.md, docs/OPERATIONS.md, docs/PLATFORM-CONSOLE-GUIDE.md and docs/architecture/builds/ACCESS-MODEL/ACCESS_MODEL_01_DESIGN.md.
- Reuse existing governance, platform routes, RBAC, moderation, legal centre, audit, alerts, release verification, loyalty and membership services.
- Existing documentation is historical evidence, not proof of current production state. Reconcile against current main, open PRs and deployed configuration before extending any capability.
- Preserve Owner-only merging, explicit Owner approval for deployments, shared migrations and activation, and the independently governed official publishing authority.

## 3. Authority and system topology

| Domain | Responsibility | Boundary |
| --- | --- | --- |
| Ownership | Constitution, delegated authority, corporate/provider ownership, release approvals and recovery | Independent recovery; no routine use of unrestricted privileges |
| Engineering | Code, API, runtime, data integrity, diagnostics, security, release execution | No inherited platform moderation, billing, publishing or customer authority |
| Platform administration | Businesses, network operations, support, policy enforcement and commercial oversight | No source-code write, database shell, credentials or deployment powers |
| Support | Intake, triage, evidence collection, communication and escalation | Case-scoped visibility; no unsupervised sanctions or technical writes |
| Business | Tenant-scoped branches, staff, loyalty and customer management | No access to other tenants or global platform authority |
| Cashier | Authorized branch service, purchases and permitted reward handover | No independent business or platform administration |
| Global customer | Own identity, memberships, rewards and participation | Direct complaint and appeal access to Tentaship; no access to others' data |

Ownership governs engineering and platform administration as distinct functions. Engineering does not supervise routine business moderation; administration does not control technical infrastructure. One person may occupy multiple roles but must use the appropriate isolated identity and session. Customer identity remains independent and global; do not create a duplicate customer account.

## 4. Target Engineering Control Centre

Proposed private hostname: engineering.tentaship.com (illustrative; use the Owner-approved domain and verify availability before provisioning). Independent access boundary with MFA, approved engineering identities, server-side authorization and no automatic trust in ordinary platform sessions.

Navigation:
- Overview — service inventory, environment, release, availability and alerts.
- Architecture — service ownership, dependencies, module-to-source map and runbooks.
- Development — repository, PRs, exact commit, CI evidence and approved release references.
- Infrastructure — Workers, DNS, bindings, queues and scheduled tasks; metadata only initially.
- Database — schema and migration inventory, connection status, runtime role and backup metadata; no arbitrary SQL console.
- Diagnostics — sanitized logs, trace IDs, errors and deployment correlation.
- Incidents — triage, severity, assignments, evidence, remediation and verification.
- Releases — approved version, migration rehearsal, deployment and rollback evidence.
- Security — access inventory, revocation, credential rotation status and audit.
- Integrations — provider dependencies and health; no credentials or unrestricted proxy.
- Recovery — independent provider access, recovery runbooks and restore-test evidence.
- Audit — immutable evidence for privileged actions and authority changes.

Use existing design tokens, responsive layout, accessible navigation and supported locale conventions. Do not expose engineering pages, menu links or internal data in public, customer, cashier or business interfaces.

## 5. Development structure

| ID | Module | Deliverable / acceptance gate | Dependencies |
| --- | --- | --- | --- |
| GOV-ENG-01 | Constitution and authority | Versioned internal constitution, responsibility matrix, delegated powers, approval and appeals rules; conflicts with prior rulings resolved by Owner | None |
| GOV-ENG-02 | Technical ownership registry | Read-only service, environment, dependency, source and provider ownership registry; explicit unknown/stale state; recovery inventory without secrets | 01 |
| GOV-ENG-03 | Engineering identity and authorization | Isolated identity/session domain, MFA, explicit grants, default denial, expiry, revocation and audit; cross-role and cross-tenant negative tests | 01–02 |
| GOV-ENG-04 | TECC interface | Protected private workspace, read-only navigation and approved registry views; unauthenticated, customer, cashier, business and ordinary admin access denied at server boundary | 03 |
| GOV-ENG-05 | Infrastructure observability | Read-only provider adapters, service/queue/cron health, release identifiers and timestamps; no fabricated status; bounded timeouts and outages handled | 02–04 |
| GOV-ENG-06 | Database diagnostics | Environment/branch identity, migration ledger and schema version, connection health and restore status; constrained queries, read-only roles and no customer data browser | 03–05 |
| GOV-ENG-07 | Error tracing | Correlation IDs, sanitized structured errors, request-to-service-to-commit mapping, redaction, bounded retention and access; synthetic trace acceptance | 04–06 |
| GOV-ENG-08 | Support and incident management | Independent customer/business complaint intake; ticket reference, routing, severity, evidence, status, appeals and engineering escalation; tenant isolation and anti-retaliation protections | 01,03,07 |
| GOV-ENG-09 | Release and rollback controls | Existing CI and release gates linked to incident, exact SHA, migration rehearsal, Owner approval, deploy verification and rollback evidence; no bypass or unrestricted execution | 02,03,07–08 |
| GOV-ENG-10 | Security operations | Privilege inventory, scoped time-limited elevation, revocation, credential rotation metadata, security incidents and independent review | 03,07–09 |
| GOV-ENG-11 | Continuity and recovery | Provider-account recovery independent of Tentaship, tested isolated restoration, documented RPO/RTO and emergency escalation | 02,06,09–10 |
| GOV-ENG-12 | Audit integration | Cross-domain audit correlation, actor/role/environment attribution, action reasons, append-only evidence and access restrictions; no secret logging | 03,08–11 |
| GOV-ENG-13 | Governance enforcement | Approved versioned policy mappings, independent complaints against staff, business enforcement and appeals; lawful notices, reason codes and due process | 01,08,10,12 |
| GOV-ENG-14 | Integrated acceptance | End-to-end role boundaries, support-to-repair lifecycle, synthetic failure and recovery drills, exact-head CI, authorized staging and explicit Owner acceptance | 01–13 |

### 5.1 Execution batches

1. Batch 1 (01–03): governance, ownership inventory and identity boundary. Complete the initial read-only registry before adding protected runtime capabilities.
2. Batch 2 (04–07): private interface and observability. No privileged writes.
3. Batch 3 (08–09): support, incidents and release evidence; reuse existing release workflows.
4. Batch 4 (10–13): security, recovery, audit and policy enforcement.
5. Batch 5 (14): integrated acceptance and public-release readiness recommendation.

Each batch is divided into reviewable PRs with independent changes grouped when safe. Check current main and open work before implementation. Do not change shared auth or migration files concurrently without coordination. No migration is assumed by this plan; any new one must follow migration governance and disposable rehearsal.

## 6. Operational escalation and bug resolution

Customer -> business support for routine business matters, OR customer -> Tentaship support directly (including complaints against a business).
Business/cashier -> business owner for local issues, OR authorized Tentaship support for platform problems.
Support -> platform administration for operational decisions; -> moderation for policy breaches; -> engineering for technical failures; -> security for suspected compromise.
Complaints against platform administrators or developers -> independent Owner-authorized review, never solely the subject of the complaint.
Engineering -> development branch -> tests -> PR -> exact-head CI -> Owner release authorization -> authorized deployment -> post-release verification -> support notification and closure.

Each case must carry a reference, classification, severity, source, authorized evidence references, affected module, environment, assignment, status, history and resolution. Separate private technical notes from customer-visible communication. Never allow a reported business to suppress a direct platform complaint. Never compensate for ledger defects through unaudited production row edits; use established correction mechanisms.

Proposed severity levels: P0 critical security/data integrity/outage; P1 severe operational disruption; P2 limited functional defect; P3 minor defect/request. Response targets, on-call coverage, breach notice and retention require Owner/legal approval; no unapproved SLA is implied.

## 7. Constitution structure and policy register

Proposed articles:
I Identity, purpose and ownership; II authority and delegation; III engineering governance; IV platform administration; V business obligations; VI global customer rights; VII branch/cashier conduct; VIII loyalty and reward integrity; IX B2B participation; X community/media/communications; XI privacy and data protection; XII payments; XIII complaints and appeals; XIV moderation and discipline; XV security; XVI incidents and accountability; XVII development/migration/release; XVIII continuity/recovery; XIX amendments and succession.

Each rule must identify its version, scope, approving authority, effective date, corresponding terms/policies, software enforcement, prohibited conduct, permitted response, appeal path and audit evidence. Applicable law takes precedence. The constitution is internal; customer and business terms, privacy notices and other binding documents require their own legal review and publication procedures. No retroactive sanction, silent rule activation or unapproved change of balances.

## 8. Security and release non-negotiables

- No developer role inherited from platform admin, owner-of-business, cashier or customer permissions.
- No pre-authentication privileged-role disclosure. All protected requests require independent server-side authentication and authorization; a hidden URL or navigation gate is not security.
- No API keys, database URLs, passwords, recovery codes, tokens, raw personal data or unrestricted logs in console responses, tickets, repository, screenshots or test evidence.
- No shell, arbitrary SQL, generic provider API proxy or automatic production mutation in TECC v1.
- Keep independent provider identities, MFA and secure offline recovery; never depend entirely on Tentaship to recover Tentaship.
- Least privilege, explicit environment identity, synthetic fixtures, bounded read-only adapters and deny-by-default access.
- Production writes, sensitive reads, export, privileged delegation, rollback and recovery require separately defined authorization, audit and applicable approval procedures.
- Never duplicate existing ledgers, customer identity, legal, publishing, moderation or billing engines.
- No merge, deployment, shared database migration, production configuration change or activation without explicit Owner authorization. Emergency procedures must be reconciled with standing release rules.

## 9. Acceptance and definition of done

For every block: record scope and source baseline; provide implementation and regression tests; verify positive and negative authorization, redaction, data isolation, failure handling and applicable accessibility; run exact-head CI; report actual evidence and limitations; seek Owner merge approval. Record implementation, tested, CI verified, merged, deployed, activated and accepted as separate states. No claim of production readiness from a documentation or unit test alone.

Programme acceptance additionally requires: verified provider ownership/recovery, protected engineering sign-in, direct complaints and appeal routing, traceable defect repair, authorized release and recovery drills, no regressions in existing participant workflows, and an Owner-approved constitution and operating runbooks.

## 10. Open decisions and implementation gates

- Actual engineering hostname and independent identity provider; MFA and recovery enrollment process.
- Named technical/security/release delegates; who may approve elevation and emergency actions.
- Scope of read-only provider integrations, credentials and retention for logs and case evidence.
- Support service levels, dispute jurisdiction, notification and appeal procedures.
- RPO/RTO, restoration test schedule and independent recovery custodians.
- Final constitutional text, legal review and policy publication authority.

These decisions are not silently approved by registering this plan. Start GOV-ENG-01/02 after the plan is reviewed; resolve relevant gates before exposing privileged runtime access.

## 11. Current status

Development plan drafted 2026-12-13. GOV-ENG-01 constitutional draft and GOV-ENG-02 offline registry first slice are prepared; tests and CI pending. See [constitution](GOV_ENG_01_CONSTITUTION_V0_1.md) and [technical access runbook](GOV_ENG_02_TECHNICAL_ACCESS_RUNBOOK.md). GOV-ENG-03/04 isolated private Worker and read-only interface first slice implemented; tests and provider activation gates pending. See [engineering access](GOV_ENG_03_04_PRIVATE_ENGINEERING_ACCESS.md). GOV-ENG-05/06 first-slice read-only diagnostics implemented; provider activation and exact-head CI pending. See [infrastructure and database diagnostics](GOV_ENG_05_06_DIAGNOSTICS.md). GOV-ENG-07–14 runtime implementation remains pending. No new runtime authorization is granted. Existing related functionality is not erased or reclassified as unimplemented. No code, migration, provider configuration, production deployment, feature activation or constitutional publication is authorized by this document.

## GOV-ENG-07/08 update — 2026-12-13

See [constitutional control register](GOV_ENG_01_CONTROL_REGISTER.md), [ownership evidence](GOV_ENG_02_OWNERSHIP_EVIDENCE.md) and [trace/support implementation](GOV_ENG_07_08_TRACE_SUPPORT.md). These records supersede prior progress notes only; no ratification, provider ownership proof or production authorization is implied.
