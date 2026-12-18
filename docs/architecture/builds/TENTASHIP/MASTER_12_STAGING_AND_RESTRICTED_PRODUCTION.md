# MASTER-12 — Staging and restricted production release record

Release commit (main tip, PR #985 squash): `b1622f1831d6412e9b10452ccfff3333635f0c0b`. Every step ran through the governed workflows with the Owner's GitHub environment approvals; none was bypassed. Status words: **deployed** (not activated, not accepted).

## Staging
| Step | Evidence |
|---|---|
| Migrations | `migrate-staging` run 50355998294 success; staging database shows 194 applied (through 0193), was 186 |
| Deploy API, web, cashier | `deploy-staging` run 50357903905 success incl. staging smoke and cashier host-isolation smoke; API `/health` 200 `environment: staging` |
| Provisional legal documents | `publish-prelaunch-legal` run 50359205115 success; `community_terms_publications` has 1 provisional `internal-cg01-*` row (labelled NOT LEGAL APPROVAL) |

## Restricted production
| Step | Evidence |
|---|---|
| Snapshot BEFORE migration | `snap-weathered-wind-atuhzzle` (`restore-point-pre-0183-0193-production-2026-12-18`, branch `br-blue-paper-atrcoge1`, LSN `0/132C82E8`, 2026-12-18T18:28:52Z), listed as a manual snapshot. A restore was NOT performed or tested |
| Migrations | `migrate-production` run 50361030110 success; production shows 194 applied, was 183 |
| Deploy API and web | `deploy-production` run 50362535068 success: authorize, full CI gate, API deploy, web deploy, blocks 2E to 2H |
| Post-deploy probes (read-only) | API `/health` 200 `environment: production`; web, `echo-grid.uk` and `cashier.echo-grid.uk` manifest 200; unauthenticated report route 404 (control off) |

## Not done / deliberately closed
- No new control was activated on production: `QUALITY_ATTACHMENTS_ENABLED` and the other new controls remain off. No unrestricted registration, commercial onboarding, live payments or real financial processing.
- Runtime-role provisioning (`provision-runtime-role`) not dispatched: needs an Owner credential and approval; Hyperdrive still connects as the database owner.
- Production legal publication not dispatched (not requested).
- Authenticated journeys on staging/production not run (no synthetic accounts); malware scanner not deployed.
- Rollback readiness: the snapshot above is the restore point; restoring it replaces production data and needs a separate explicit Owner instruction. Rollback of code is a redeploy of the previous main commit through the same governed workflow.
- Final public-release signature: reserved, not issued.
