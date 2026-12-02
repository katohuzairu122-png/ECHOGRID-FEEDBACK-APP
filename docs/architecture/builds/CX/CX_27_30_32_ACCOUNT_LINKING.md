# CX-27/30/32: verified account linking, switcher and identity association (2026-12-02)

Status: IMPLEMENTED and merged to `main` (#675 API and schema, #676 web). Verified by unit, component and real-PostgreSQL integration tests and by hosted CI. NOT applied to staging or production: migration `0122_identity_links` is unapplied, and no link feature is active until it is released on the Owner's instruction.

## Purpose
Let one person who has both a customer account and a business account link them deliberately, then move between the two workspaces. A link is proof of a shared person, never a shortcut to access.

## Design rules (as built)
- **Verified link only.** Linking asks for the OTHER account's own password (independent credential verification); matching email or phone is never enough, and nothing links automatically.
- **No access from a link.** A link grants no session and no privilege. Switching asks for the target account's password again, using the email recorded on the server, and issues that domain's own session only.
- **Unlinking** needs the caller's own password. Existing accounts are never deleted or silently merged.
- **Excluded accounts.** Managed cashier users and platform-role users can never be linked.
- **One active link per side**, enforced by partial unique indexes. A link is immutable once made.
- **Database guards.** A trigger keeps the pair immutable and refuses delete, truncate and revival (`ENABLE ALWAYS`, plus `identity_links_no_truncate`).
- **Rate limiting.** The password-checking endpoints use the strict staff login limit.
- **No enumeration.** Failures are generic; account types are not revealed before authentication.

## Components
- Schema and migration: `apps/api/src/db/schema/identity-links.ts`, `apps/api/drizzle/0122_identity_links.sql`; rollback `docs/architecture/builds/TENTASHIP/rollback/0122_rollback.sql`.
- API: `apps/api/src/identity-links/` (service, routes), `repositories/identity-link.repository.ts`, `customer-auth/customer-credential-verifier.ts`, `AuthService.verifyCredentials` and `verifyOwnPassword`; shared types `packages/shared-types/src/identity-links.ts`.
- Governance: `identity_links` is classified in the customer-data inventory (identity_authentication) and in the runtime-role manifest, provision and verify scripts.
- Web: `lib/actions/identity-links.ts`, `lib/identity-link-status.ts`, `components/account/linked-accounts-card.tsx`, placed on the customer profile page and on business settings; messages in four languages (`common.linkedAccounts`).

## Release prerequisites (Owner instruction needed for each)
1. Review and apply `0121` (email verification tokens) and `0122` to staging first. Production and staging ledgers are at 0109, and 0110 to 0120 are also unapplied.
2. Run the runtime-role provisioning and verification scripts after the migration.
3. Deploy the API, then the web, and smoke-test link, switch and unlink on staging with real accounts.
4. Real-device and installed-app checks are still to be done.

## Known limits
- Not exercised against a live deployed API; local integration and hosted CI only.
- The browser suite signs business owners up through a test-only database step that records email verification (no inbox exists in CI).
