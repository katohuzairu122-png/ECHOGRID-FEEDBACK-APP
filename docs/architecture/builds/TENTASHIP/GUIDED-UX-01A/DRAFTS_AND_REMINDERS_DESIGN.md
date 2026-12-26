# GUIDED-UX-01A — Durable drafts and reminders design (for UX-01D)

Status: DESIGN ONLY. No migration is created or applied in UX-01A. Any table below is a proposal that needs a separate Owner migration approval under `docs/MIGRATION-GOVERNANCE.md`.

## 1. Can existing infrastructure carry cross-feature continuity?

| Need | Existing | Verdict |
|---|---|---|
| Per-feature draft rows | surveys, survey versions, programmes, card designs, communication campaigns, business posts, public profile (BDPN) (see `ARCHITECTURE_BASELINE.md` section 3) | Reuse. These stay the source of truth for their content. |
| Draft for features with none | feedback forms, registrations, staff invitations | Missing. |
| One list of "unfinished tasks" across features | none | Missing; needs an index. |
| Reminder surface | operational inbox derives items on read without storing new personal data (`apps/api/src/notifications/operational-inbox.service.ts`) | Reuse for in-app reminders. |
| Reminder state (snooze, dismiss, last reminded) | none | Missing. |
| External delivery | `notification-delivery.service.ts`, `notification-job.ts`, category consent (0208), cron in `apps/api/wrangler.toml` | Reuse, opt-in only. The `notifications` table cannot address a person with no business (`business_id` NOT NULL, `recipient_address` NOT NULL, V), so it is not the in-app store. |
| UI-state precedent | `apps/api/src/db/schema/guidance-progress.ts` (ids, step numbers, flags; no personal data) | Pattern to copy for scope and privacy. |

Conclusion: a thin new index is needed; feature content is not copied.

## 2. Minimum storage model (proposal, not applied)

One additive table, working name `guided_workflow_drafts`:
- `id` uuid, `workflow_id` text (registry key), `workflow_version` int
- scope: `business_id` uuid null, exactly one of `user_id` / `customer_id` (same CHECK pattern as `notifications` and `notification-preferences`, V)
- `subject_ref` jsonb null: pointer to the feature's own draft (for example `{ table: 'surveys', id }`) so content is not duplicated
- `payload` jsonb null: only for workflows with no feature draft; passed through the engine's `secret: false` allow-list; size capped (proposal 32 KB)
- `step_id` text, `revision` int, `status` (`open | completed | abandoned | expired`)
- `last_edited_at`, `expires_at`, `snoozed_until`, `dismissed_at`, `last_reminded_at`, `reminder_count`
- indexes on `(business_id, user_id, status)` and `(status, last_edited_at)`; unique on `(principal, business, workflow_id, client_draft_id)` for idempotency
- runtime role manifest entry INSERT/SELECT/UPDATE, no DELETE (the pattern used for 0208)
No table holds passwords, OTPs, payment credentials, verification proof or message bodies.

## 3. Lifecycle
- Create on first confirmed server save. Autosave at step boundaries (not per keystroke), debounced; every save carries `revision` and the idempotency key.
- Resume: load by id, re-authorize, check `workflow_version`, open at `step_id`.
- Complete: set `completed` in the same transaction as the feature's publish or activation so a reminder cannot outlive completion.
- Expire: `expires_at` default proposal 30 days after last edit, then `expired` (content of feature drafts untouched; only the index row closes). Cleanup job is a daily cron already available.
- Ownership or permission change: resume re-checks permission; a revoked user sees nothing and the reminder is suppressed.

## 4. Reminder policy (Owner defaults, configurable)
- Eligible about 24 hours after `last_edited_at`; then no more often than every 72 hours; aggregate several drafts into one item; stop on completion, dismissal, expiry or revocation.
- Wording: "Review and publish" for finished-but-unpublished drafts, never "live". No draft text, no personal data, no names; only workflow label, count and a deep link.
- Controls: Resume (opens the engine), Snooze (stores `snoozed_until`), Dismiss (stores `dismissed_at`, keeps the draft). An "Unfinished tasks" list is always reachable without reminders.
- Suppress while the user has the same draft open (heartbeat or recent save), and dedupe across devices (one item per draft).

## 5. Where reminders appear
1. Default, in-app: computed on read in the operational inbox (no new copy of personal data) plus an "Unfinished tasks" entry in the Menu. No cron needed for in-app.
2. External (email or SMS) only with user opt-in and the existing consent categories and business notification settings; content limited to the generic reminder text; scheduling via the existing job queue. Production scheduler activation and any external send are separate Owner approvals.

## 6. Registration (no secrets, no existing account)
- Customer and business sign-up have no authenticated principal for most steps. Recommendation for v1: no server draft for anonymous steps; keep non-sensitive field values only in the same browser tab session; no cross-device resume.
- Reminders for an unfinished registration are an external message to someone who has not yet consented. Recommend NOT in v1; after the email is verified, an opt-in checkbox may enable a single, token-linked reminder. Resume token: short-lived, single purpose, hashed at rest, server verified, revocable; the reminder never reveals whether an address is registered (anti-enumeration, see `signup-request-form.tsx`).
- Owner decision D6.

## 7. Privacy and audit
- Scope isolation by principal and business, enforced on the API.
- Audit events (existing audit infrastructure) for create, resume, complete, expire, dismiss and any external send; metadata carries ids and counts, never content.
- Retention follows the expiry above; erased customers: rows scoped by `customer_id` are removed by the existing erasure path (U: confirm which job handles it).

## 8. Idempotency and concurrency
Server dedupes by the unique key; `revision` mismatch returns 409 and the engine reloads; two tabs editing one draft show the latest and warn.

## 9. Feature flags
Proposed independent controls, default closed: `GUIDED_DRAFTS_ENABLED`, `GUIDED_REMINDERS_INAPP_ENABLED`, `GUIDED_REMINDERS_EXTERNAL_ENABLED`. None changes existing Community, badge, shuffle or drop controls.

## 10. Is a migration necessary?
Yes for cross-feature Resume and reminder state (the index table above). No for the engine itself, for in-app display of existing feature drafts as a read-only list (that could ship first from existing tables), or for converting posts, profile, communications and programmes whose drafts already exist. Recommended order: engine first, read-only unfinished-tasks list from existing drafts second, new table third (Owner approval).

## 11. Open decisions
D5 expiry length, D6 registration reminders, D7 external reminder channels, D8 table versus per-feature extension (see `OWNER_DECISION_REGISTER.md`).
