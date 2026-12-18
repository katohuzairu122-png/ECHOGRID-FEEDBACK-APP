# MASTER-08 — Communication completion

Status words are strict. Everything below is **implemented and tested locally**; nothing is deployed or activated by this block.

## Delta delivered
- Platform administrators' operational inbox now also lists reports awaiting review (`report_submitted`), operational incidents (`incident_reported`) and sanction appeals (`appeal_submitted`) (migration 0192, read-model UNION over `quality_reports` and `customer_sanction_appeals`). Items show the category code only: no reporter identity, no free text. Items leave the inbox once handled. Read marks and per-kind mute preferences reuse the existing tables. Business scope never sees platform kinds.
- Labels for the 3 kinds in 16 locales (12 machine-drafted locales remain AI_TRANSLATED, not human-reviewed).

## Verification matrix (existing delivery infrastructure reused, no parallel system)
| Requirement | Evidence |
|---|---|
| Admin notified: business registration, verification request | existing inbox kinds `business_registered`, `verification_submitted` (operational-inbox integration test) |
| Admin notified: reports, incidents, appeals | new `operational-inbox-review-kinds.integration.test.ts` (2 tests) |
| Owner notified when customers join; optional welcome message/gift | `member_joined` kind and LP-02/LP-03 welcome gift (existing integration tests, passing) |
| Staff invitation delivery/acceptance, customer email verification, password recovery, business messaging, delivery retry, duplicate prevention | ~170 existing integration tests across 16 files (151 passed, 6 skipped) run against local PostgreSQL |
| Preferences, consent, privacy | per-kind mute; read marks per user; no reporter data in items |
| Security events | confidential vulnerability path is separate (not duplicated here) |

## Not covered / dependencies
- Live email delivery in staging/production needs the Owner-approved deployment (MASTER-12).
- Security-event notifications stay on the confidential vulnerability workflow.
