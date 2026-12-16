# PCC-OD04-D: platform staff invitations

Status: implemented and tested locally. Migration 0178 is NOT applied to any shared database. No email is sent and no email provider is configured. The web screen is not built.

## Rules implemented (API, `apps/api/src/platform/staff-access.routes.ts`)
| Requirement | Implementation |
|---|---|
| Single-use token | 32 random bytes (`psi_` + 43 base64url characters). Only the SHA-256 hash is stored (unique). Acceptance fills `accepted_at` once, and the trigger forbids any second change |
| Expiry | Default and maximum 72 hours (CHECK constraint); `ttlHours` 1 to 72. Expired tokens answer the generic invalid answer. Re-issuing for the same email closes an expired row first (revoked with a recorded reason, never deleted) |
| Verified email | Acceptance needs an authenticated, active, non-deleted, non-business account whose `email_verified_at` is set and whose email equals the invited email. No account is created and no credential is set by this feature |
| Explicit role | Exactly `support` or `billing` (CHECK constraint and request validation). Least privilege: named permissions are still granted separately by the owner (`/grants`) |
| No Owner assignment | `admin` cannot be invited, and the owner designation is a database row written only by the migrator runbook, so no invitation can create an owner or an administrator |
| Who issues and revokes | The verified platform owner only, re-resolved from the database under row locks (`OWNER_AUTHORITY_REQUIRED` otherwise). Administrators may read the list |
| Revocation | `POST /invitations/:id/revoke` with a reason (8 to 500 characters); a revoked token can never be accepted |
| No oracle | Unknown, used, revoked, expired, wrong-account, unverified and suspended attempts all answer the same 404 `INVITATION_INVALID` |
| Audit | `platform.staff_invitation_issued`, `_revoked`, `_accepted` (entity `platform_staff_invitation`) and `platform.staff_role_changed` with `via: invitation` on the account history. The email address is not copied into audit metadata |
| Immutability | Database trigger: never deleted, never truncated, never rewritten except the one-time acceptance or revocation |
| Runtime least privilege | `platform_staff_invitations`: INSERT, SELECT and UPDATE of five named columns only (manifest and generated SQL regenerated) |

## Routes (`/api/v1/platform/staff`)
`GET /invitations` (admin, no token or hash); `POST /invitations` (owner; returns the raw token ONCE); `POST /invitations/:id/revoke` (owner); `POST /invitations/accept` (any authenticated account, succeeds only for the invited verified email).

## Delivery
The owner receives the token once and must hand it over out of band. Sending it by email needs an approved provider and Owner authorization; that is a separate, unbuilt step. A raw token is never stored, logged or returned by any later call, so a lost token means revoke and re-issue.

## Not built or not verified
Web screens for issuing, listing and accepting; email delivery; role expiry (`expires_at` on the role, design only in the D-3 proposal); a per-IP limit specific to acceptance (the global API limiter applies); a human or browser test. Migration 0178 must go through `docs/MIGRATION-GOVERNANCE.md` with the Owner's authorization.
