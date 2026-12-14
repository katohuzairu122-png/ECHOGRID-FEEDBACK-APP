# GOV-ENG-13/14 — Governance enforcement and integrated acceptance

Status: final planned development batch, partial implementation and source acceptance tests authored. No ratification, live certification or release.

## Governance enforcement
Existing constitutional draft v0.1 is not effective law or policy. The support system retains tenant isolation and customer identity checks. Existing moderation, loyalty, payment and release systems remain authoritative. Development-only customer appeal submission and own-status endpoint reuse resolved support cases. Separate expired/revoked-safe, explicitly configured support:independent-review grant PLUS existing platform admin authentication; rejects impersonation/cashier, prior decision participants, unavailable prior identity evidence and business-role conflicts. One appeal per case, idempotent same reason, atomic one-time review; review_required is evidence only, not automatic reversal or sanction. The provisional reason/outcome taxonomy is not approved policy. Disposable SQL fixture outside journal, no grants or shared migration. Independent reviewer queue/UI, business appeals, staff complaint authenticated transport and assigned reviewer evidence (existing domain policy only), appeal notice/retention/deadlines, full conflict-of-interest checks and production integration pending.

## Reconciliation
Main merged #895 and #897; preserve all media hardening and foundation files, merge env and schedule additions. Merged unexpected error reference is reused for optional request trace correlation; no conflicting trace identity. Existing support case policy retained.

## Closure matrix
01 constitution draft/control mapping; Owner ratification/legal review pending.
02 provider observations; actual independent ownership, Stripe and recovery custody pending.
03–04 private auth/UI; live Access/MFA/host/grants pending.
05–06 fixed metadata and read-only DB diagnostics; provision separate bindings and verify identity/roles and live health.
07 failure trace projection; telemetry retention, binding and incident linkage pending.
08 support migration 0173, customer/admin pages; grants, business UI, retention and end-to-end acceptance pending.
09 release review; provider environment settings, signed deployment version and rollback rehearsal pending.
10 security review, deny overlay; live revocation, MFA and credential custody pending.
11 observed snapshot/history inventory; backup objectives and isolated restoration pending.
12 D1 schema and authenticated audit writes; provisioning, retention and cross-provider integrity pending.
13 synthetic appeals and independent reviewer policy; legal approval, staff complaint transport and production runtime pending.
14 source acceptance tests plus existing hosted workflows; exact-head CI, disposable SQL fixture rehearsal, browser and provider acceptance pending. Never mark operationally accepted from source inspection alone.

## Release gate
Verify exact head with CI, schema drift, runtime role checks, disposable Postgres and D1 evidence; independently review complaint/appeal conflicts, retention and access. Explicitly approve provider bindings and scope, restore rehearsal and live private hostname; validate authenticated staging journeys, denied tenant access, revoked and expired sessions, audit fail-closed, trace evidence and release boundary. Obtain Owner approval for shared migration, deployment and activation separately. No unrestricted SQL or provider proxy. No shared database or provider mutation performed.
