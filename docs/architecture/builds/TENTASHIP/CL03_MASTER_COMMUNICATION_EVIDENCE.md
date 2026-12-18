# CL-03 MASTER-COMMUNICATION: evidence (TENTASHIP-OD-MASTER-01-CL)

Status: implemented, tested. CI verified, merged and deployed are not claimed here.

## Coverage of the CL-03 list (reconciled against the repository)

| Capability | State | Where |
|---|---|---|
| Staff invitation email | NEW in this block | `apps/api/src/platform/staff-invitation-email.ts`, `POST /platform/staff/invitations` |
| Customer email verification, password recovery | Existing, unchanged | `src/auth/auth-emails.ts`, `src/auth/password-reset.ts` (account-security mailer, real send outside development) |
| Business team invitations | Existing | `team.routes.ts` `sendInvite` |
| Admin and owner notices of business registrations and new memberships | Existing (derived inbox) | `operational-inbox.service.ts` kinds `business_registered`, `member_joined` |
| Preferences and read history | Existing | `operational_inbox_preferences`, `operational_inbox_reads` |
| Idempotency and duplicate prevention | Existing and extended | inbox rows are derived from source rows (no duplicate possible); `notifications` log is write-then-mark; new staff-invitation delivery is sent once per issued invitation and audited |
| Delivery-failure handling and retry | Existing and extended | queue consumer marks failed and rethrows; staff invitation delivery retries once and never blocks the invitation |
| Paid third-party services | None added | reuses the existing Resend provider |

## Staff invitation email contract

- Link: `<WEB_BASE_URL>/platform/staff/accept#token=<psi_token>`. The token is in the URL fragment, so it is never sent to a server or written to server logs.
- Delivery happens after the invitation transaction commits. The raw token is still returned once to the issuing owner, with `delivery: { status: sent | failed | skipped, attempts }`.
- `skipped` when `WEB_BASE_URL` or the email provider is not configured (tests, local development).
- Failure logs carry only the event name, attempt and provider status, never the token or recipient.
- An audit row `platform.staff_invitation_email_<status>` is written (attempt count only).
- Acceptance is unchanged: authenticated account with a verified matching email, `POST /platform/staff/invitations/accept`.
- The accepting page `/platform/staff/accept` does not exist yet. The administrative interface belongs to ChatGPT (reads the fragment and posts it to the accept endpoint). This is a genuine cross-workstream dependency.

## Verification

- Unit `staff-invitation-email.test.ts`: 6 passed.
- Integration `pcc-od04-d-staff-invitations`, `pcc-18c-staff-access`: 16 passed.
- eslint, `tsc --noEmit`, `tsc -p tsconfig.test.json`: clean.
