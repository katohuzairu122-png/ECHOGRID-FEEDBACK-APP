# PCC-18 — Tamper-evident customer moderation history

Status: implemented and tested locally; hosted CI pending; migration 0175 NOT applied to any shared database.

## Purpose and scope
Owner scope: PCC-05 within ACCESS_MODEL_01 D3 option A ("present, not exposed" stays as ratified). Inspection showed that warn, limit, suspend, ban and lift (the "restrict" and "reactivate" actions) already exist with a mandatory reason, a warning prerequisite and an audit entry. The missing piece was tamper evidence for the history the console shows: `customer_sanctions` was append-only by application convention only. PCC-18 adds exactly that, and nothing that widens personal-data exposure.

## Design
- Migration `0175_customer_sanctions_tamper_evidence.sql` (additive, no data changed except sealing):
  - columns `chain_seq`, `prev_hash`, `entry_hash`; unique `(customer_id, chain_seq)`;
  - `customer_sanction_entry_hash(...)` (SHA-256, length-prefixed reason, UTC timestamps, versioned prefix);
  - BEFORE INSERT trigger fills the chain under a lock on the customer row, so application code cannot forge or skip it;
  - BEFORE UPDATE/DELETE guard and BEFORE TRUNCATE guard (same pattern and honesty as `audit_log`, migration 0085); the only allowed UPDATE is PostgreSQL's own `ON DELETE SET NULL` on `actor_user_id`, which is therefore outside the hash;
  - `customer_sanctions_chain_status(customer)` read-only verifier.
- Existing rows are sealed as found (numbered per customer by `created_at`, `id`). This cannot prove the history was intact before the migration.
- API: `GET /platform/customers/:id/history-integrity` (support, admin). Returns validity, entry count, first broken sequence, audited entry count and `tailTruncationSuspected`. No reasons, hashes or personal data. Each check is audited (`platform.customer_history_verified`); each applied sanction's audit entry now also carries its `entryHash`.
- Web: an integrity card on the customer detail page (status when verified, alert when broken or when the audit trail holds more actions than the chain, and an explicit "unavailable" state; it never claims the history is fine when the check cannot be read).
- Customer data inventory: `customer_sanctions` is now flagged append-only; treatment of customer data on erasure remains `UNDECIDED_REQUIRES_OWNER_POLICY` (unchanged).

## What it proves and what it does not
Proves: an edited entry, a removed middle entry, and (with the immutable audit trail) a removed newest entry. Does not stop the table owner or a superuser from disabling the trigger (stated in the migration, same as 0085); a real boundary needs a separate non-owner runtime role, an Owner architecture decision. Runtime role needs no new grants (INSERT and SELECT on `customer_sanctions`, UPDATE on `customers` already exist); the new functions are SECURITY INVOKER.

## Rollout (needs the Owner)
1. Merge the PR (Owner).
2. Apply migration 0175 to staging, then production, only on the Owner's explicit instruction naming the environment (docs/MIGRATION-GOVERNANCE.md; verify migration state before deploying code that calls the verifier).
3. Deploy. Before the migration is applied the integrity endpoint fails (missing function) and the page shows "Integrity check unavailable".

## Verification evidence
- `pcc-18-customer-history-integrity.integration.test.ts` 5/5 on real PostgreSQL: role scoping, chain and audit hash, content never returned, guards (UPDATE, DELETE, TRUNCATE, direct actor nulling refused; user deletion nulls only the actor), edit, gap and tail truncation detected, concurrent appends serialised.
- Regression on the migrated database: `privacy-lifecycle` 35/35, `customer-data-inventory` 2/2, `pcc-05-06-management` 2/2, `pcc-04-command-centre` 3/3.
- Smoke on a database that already held sanctions before the migration: backfill produced a valid chain; an owner-level edit with the trigger disabled was reported at the exact entry.
- Web: page test 4/4; i18n: 5 keys in en, fr, es, ar plus a 12-language draft batch (`b8m-customer-history-integrity.json`), registry revision hashes renewed.
