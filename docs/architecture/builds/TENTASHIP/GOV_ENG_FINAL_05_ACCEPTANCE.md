# FINAL-05 — Integrated operational acceptance

Status: contained HTTP, database and Chromium acceptance expanded; exact-head CI pending. No production or provider activation.

## Verified previous evidence
PR #901 head 39254ea36771f1054413b07690b1d19168418512: dedicated GOV-ENG disposable recovery acceptance passed. At inspection 25 workflows succeeded and CI/CD plus rerun PG18 disposable compatibility were in progress. Prior PG18 attempt failed Stripe oversize minute-bucket assertion (2 instead of 1). The handler already accepts an injectable clock; the test now uses a fixed within-minute timestamp and explicitly verifies a distinct next-minute bucket. No Stripe runtime change.

## New acceptance
Real Hono routes with signed synthetic customer/staff identities and loopback PostgreSQL, isolated appeal schema: missing/wrong token, ordinary staff exclusion, shared environment refusal, own case/history authorization, resolved-case requirement, reviewer grant, previous reviewer exclusion, decision/replay and revocation. Customer and business service-level persistence tests remain. Engineering signed request test exercises recovery and audit scopes and revocation; default-off, audit failure and independent release scope tests remain. Contained Chromium on actual static appeal-panel render: three reason options, submission affordance, reviewed/submitted states. This is not a full authenticated browser/server-action test; no actual form submission claimed by browser fixture.

## Operational closure barriers
Staff complaint transport and independent escalation, production appeal migration/grants, complete locale coverage, browser journeys with a deployed private host and live authentication, provider metadata, D1/KV/Hyperdrive provisioning, live MFA/revocation and recovery, Owner decisions and production certification remain outstanding. No evidence of real production account use or credential exposure. No release preparation/dispatch or shared migration performed. FINAL-06 excluded.
