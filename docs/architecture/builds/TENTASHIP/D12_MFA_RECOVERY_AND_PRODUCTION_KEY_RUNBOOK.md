# D12 authenticator recovery and production `MFA_ENCRYPTION_KEY` runbook

Owner-operated. Claude never creates, sees, transmits or stores the key.

## A. Production `MFA_ENCRYPTION_KEY` (Owner, on your own machine)

Requirements: production-specific (never the staging value), at least 32 random bytes, stored only in the Cloudflare secret store and your password manager (plus an offline escrow copy under your recovery plan). It seals the staff TOTP secrets; losing it makes every enrolled authenticator unusable (recovery then re-enrols them), and changing it invalidates every existing sealed secret.

1. Generate locally (the output stays on your terminal, never paste it into a chat or ticket):
   ```bash
   openssl rand -base64 48
   ```
2. Set it on the PRODUCTION Worker with no `--env` flag (the `--env staging` secret is separate), and paste when prompted:
   ```bash
   cd apps/api && npx wrangler secret put MFA_ENCRYPTION_KEY
   ```
3. Confirm only the name exists (the value is never shown): `npx wrangler secret list` shows `MFA_ENCRYPTION_KEY`.
4. Do NOT rotate or overwrite it later without an approved recovery plan: a rotation needs a re-sealing step or a mass re-enrolment (use the recovery below), and the old value must be kept until that completes.

## B. Authenticator recovery model

An account holder who lost the device uses `POST /staff-mfa/recovery/request` (password) -> the one-time code arrives by email -> `POST /staff-mfa/recovery/confirm-email` -> an INDEPENDENT approval -> a 24-hour cooling-off -> `POST /staff-mfa/recovery/complete` (password again). Completion, in one transaction, replaces the sealed secret with a value nobody holds, returns the factor to "pending" (the person enrols again), revokes every session, cancels every outstanding action proof and writes audit rows. Every state change is emailed to the account holder, who can cancel (`POST /staff-mfa/recovery/cancel`) during the cooling-off. A request lapses after 72 hours; one open request per account. No route resets a factor on a password alone or on one party's word.

Independent authority:
- Another platform administrator: `GET /platform/staff-mfa-recovery`, then `POST /platform/staff-mfa-recovery/:id/approve` with a recorded reference (8 to 200 characters) AND that administrator's own current authenticator code. Never the requester (route and database check).
- A sole platform administrator (nobody else can approve): the migrator break-glass runbook below.

### Break-glass approval (migrator, sole administrator only)

Preconditions the Owner verifies out of band (a call or in person with the account holder, recorded in the reference): the person has made the request, confirmed the mailbox, and the reference names the verification (decision record or ticket; never a credential). Run as the migrator role, by the Owner, one request at a time:

```sql
UPDATE staff_mfa_recovery_requests
   SET status = 'approved', approver_kind = 'migrator_runbook',
       approval_reference = '<reference, 8-200 chars>', approved_at = now()
 WHERE id = '<request id>' AND status = 'pending_approval' AND email_verified_at IS NOT NULL
RETURNING id, user_id;
```

The cooling-off and the password still apply; the table's CHECK constraints refuse an approval that skipped the mailbox. The runtime role cannot do this (it has no path that sets `migrator_runbook`).

## C. Operational notes

- Access tokens already issued live until their short expiry; every refresh token is revoked at completion (the same behaviour as a password change).
- A pending request is visible to platform administrators; reject with `POST .../:id/reject`.
- Migration 0216 is a file until the Owner applies it; the provisioning manifest already lists the table (`INSERT, SELECT, UPDATE`, never DELETE).
