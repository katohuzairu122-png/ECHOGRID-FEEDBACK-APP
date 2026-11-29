# Split 09 B2B network migration notes (0110–0115)

These migrations are additive and have not been applied to staging or production.

## Migration contents

- **0110** adds partnership requests, lifecycle events, and partnerships. It adds unique pair/idempotency indexes and request expiry/cooldown access indexes. The 10-request cap is computed against each sender business's existing IANA `defaultTimezone`.
- **0111** adds in-app business notifications/read receipts, partnership messages/read receipts, non-binding collaboration proposals/events, abuse reports, and append-only moderation evidence. It adds lifecycle guards and `ENABLE ALWAYS` protections for immutable ledgers.
- **0112** adds participation withdrawal evidence and participation history. It extends the guarded participation state machine so withdrawal is terminal.
- **0113** replaces the participation-history single-column reference with a composite `(participation_id, business_id)` foreign key, backed by a matching unique parent key. This prevents a history row from naming one business while pointing at another business's participation and satisfies the repository's tenant-reference coverage gate.
- **0114** adds explicit platform-admin actor context to partnership lifecycle evidence, administrator termination attribution and reason, a partnership link/index for moderation actions, and the `terminate_partnership` action type. Existing event actor context is backfilled as `business` or `system`; existing lifecycle and moderation rows remain intact.
- **0115** replaces the moderation action's independent partnership reference with a composite `(partnership_id, target_business_id)` reference to `(id, business_a_id)`. The matching unique index is created before the foreign key, so PostgreSQL rejects any moderation record that pairs a partnership with an unrelated business.

## Replay and upgrade requirements

- Generate/apply using the repository's Drizzle migration runner and journal; do not edit migration counts in scripts or workflows.
- Before any shared environment deployment, verify the migration prefix and schema compatibility through the existing release gates.
- The migrations require PostgreSQL and existing schema through the current journal prefix. Clean replay and upgrade testing from the current baseline must run in CI or an authorized disposable PostgreSQL database.
- Hosted CI previously applied 0110–0113 on the PR #645 ephemeral PostgreSQL service. Migrations 0114–0115 clean replay and upgrade verification are pending on the follow-on PR. No shared database was changed.

## Recovery

These tables contain request, consent, message, proposal, notification, and moderation history. **Do not roll back by dropping tables, columns, or rows.** Migration 0114 backfills only the new actor-role discriminator from the existing actor pair and preserves all existing event identities and timestamps. Migration 0115 adds an index and strengthens a nullable moderation reference without rewriting existing moderation history. If an upgrade fails before commit, use the migration runner's transaction rollback where supported, preserve the database, and capture the failing statement. If a migration commits but the application release must be reversed, deploy a compatible application revision that leaves the additive schema unused; repair with a new forward migration after diagnosis. Restore from a verified backup only under the existing database-recovery procedure. Never modify staging or production as part of this development branch.

Participation withdrawal is terminal, request and relationship events are append-only, and sent B2B messages/notifications are preserved. Corrections belong in a later additive migration and auditable forward-only repair.
