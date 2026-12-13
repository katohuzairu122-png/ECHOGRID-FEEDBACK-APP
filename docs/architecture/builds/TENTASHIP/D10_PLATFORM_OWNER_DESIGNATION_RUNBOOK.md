# D10 — Platform-owner designation runbook (prepared; NOT executed)

Status: prepared 2026-12-13 after the Owner named the account in-session (the address is deliberately not written in this repository; it is supplied as `<OWNER_EMAIL>` at execution time). Environments named by the Owner: staging and production. Nothing has been run, no migration applied, no row written.

## Read-only findings (2026-12-13, SELECT only, both environments)
- The named account exists and is an active platform administrator (`platform_role = 'admin'`, `status = 'active'`).
- It is the only active platform administrator and the only platform staff account in each environment.
- `platform_owner_designations` does not exist in either environment: migration 0164 (and 0163–0168) are not applied. The designation therefore cannot be made until those migrations are separately authorized and applied (ledger today: 162 rows).

## Preconditions (each needs the Owner's explicit instruction naming the environment)
1. Restore point (snapshot) of the target environment.
2. Apply migrations 0163–0168 in order through the governed migrator (staging first, read back the ledger, then production).
3. Confirm the account is still an active platform administrator.

## Designation (migrator runbook only; the application runtime role has SELECT only)
The guard trigger accepts the insert only for an active platform administrator and allows exactly one open row.

```sql
INSERT INTO platform_owner_designations (user_id, designation_reference)
SELECT id, 'OWNER-D10-2026-12-13-<ENV>' FROM users
WHERE email = '<OWNER_EMAIL>' AND status = 'active' AND platform_role = 'admin';
-- expect INSERT 0 1
```

Verify (read-only): exactly one open row (`ended_at IS NULL`), `user_id` equals the account, no delegations exist, `NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED` remains absent so direct publication stays closed.

Rollback: a designation can only be ended once (`ended_at` and `ended_reference` together); rows are never deleted.

## "Room for two administrators" — proposed values for Owner approval (ruling D11; nothing enforced yet)
The Owner chose: reserve two delegated direct publishers, and add a limit. The exact semantics are proposed, not built:
- Maximum of three active platform administrator accounts: the owner plus two more. Purpose: bound administrative authority and keep two independent approvers available for the two-approver path. Enforcement (proposed): a database trigger on `users` refusing a fourth active `platform_role = 'admin'`, plus a service check with a clear message.
- Maximum of two simultaneously active official-publishing delegations (`network_publishing_delegations`, status not revoked). Enforcement (proposed): a database trigger on insert, delegation granted only by the owner as today.
- Neither value changes any current account: today there is one administrator and no delegation.
**Owner clarification (2026-12-13): "one administrator and two delegates".** Read as: one platform administrator (the owner) and two delegated official publishers.
- Delegation limit (two simultaneously active delegations): consistent with the architecture; ready to build as migration 0169 (trigger on `network_publishing_delegations`) once the Owner confirms.
- Administrator limit of one: CONFLICTS with existing architecture and is NOT built. The independent two-approver path for all non-owner official publishing needs a second distinct administrator approver, and about 50 API test files create several admin accounts. A hard cap of one admin would disable that path. The owner already is the only designated authority (`platform_owner_one_open_uq`); administrator count is separate. Recommended: no cap trigger on `users`; keep one owner designation, two delegations. Needs an Owner decision (keep the path and cap delegations only, or accept disabling the two-approver path).
