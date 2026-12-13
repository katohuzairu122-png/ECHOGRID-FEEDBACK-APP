# GOV-ENG-03/04 — Independent engineering access and private workspace

Status: first development slice, not provisioned, deployed or activated. Runtime code and tests are authored; hosted CI pending.

## Boundary

A standalone Worker, not a route in apps/api or apps/web. No public navigation, service binding, database, provider API, dependency on Tentaship login, or production release workflow is introduced. Its Wrangler configuration disables workers.dev and preview URLs; no custom domain or route exists; both enable and policy-attestation controls default false.

Every request requires an RS256 Access application assertion from an explicitly configured issuer and single audience, signed by a pinned public JWK, with a human subject, valid iat/nbf/exp, and a maximum 15-minute token lifetime. Ordinary admin/staff/customer/cashier credentials, unverified email headers and service tokens do not grant access. A separate explicit subject grant permits only engineering:read, expires and must not be revoked. Evaluation is per request using current deployed configuration. Malformed/missing configuration fails closed. This is not a dynamic delegation service: removal or revocation requires an authorized configuration update and Access-side revocation. No runtime write authority is available.

Cloudflare Access independent MFA is a required activation gate; the assertion by itself does not prove MFA. TECC_ACCESS_POLICY_ATTESTED is a deliberate Owner-controlled gate, not a cryptographic MFA claim. Verify dedicated identity provider, MFA policy, short session duration, audience/issuer and no bypass or service-token rule before setting it. Do not enable either control before verified staging and Owner authorization. Independent recovery remains through provider accounts.

## Configuration inventory (no real values in repository)

- TECC_ACCESS_ISSUER: exact HTTPS team domain.
- TECC_ACCESS_AUDIENCE: dedicated 64-hex Access application audience.
- TECC_ACCESS_PUBLIC_JWKS: approved public RSA RS256 signing keys with kid, n, e, alg and optionally use. Retrieve only from the approved tenant's cert endpoint; pin via governed configuration, rotate during overlap; stale/missing keys deny access. No dynamic URL or network request from the Worker.
- TECC_READ_GRANTS: JSON list of explicit {subject, permission: "engineering:read", expiresAt: Unix seconds, revoked: false} records, stored privately; no automatic staff inheritance.
- TECC_ENABLED and TECC_ACCESS_POLICY_ATTESTED: false by default.

Provider documentation: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/ and https://developers.cloudflare.com/cloudflare-one/access-controls/policies/mfa-requirements/.

## UI and testing

Twelve protected read-only pages use the existing technical catalogue and explicit unknown live status. Responsive semantic navigation, no JS, no forms, no external assets, no cached responses. No live monitoring or incident workflow is simulated. Access emits fixed structured allow/deny events; authorized pseudonymous subject only. Durable audit, role administration, localization and design-token fidelity are later acceptance work.

Run from repository root:
```sh
pnpm --filter @echo-grid-feedback/api exec vitest run scripts/acceptance/engineering/engineering-worker.test.ts
```
Existing API test discovery and test typecheck include this folder. Real staging Access, browser acceptance, signed claim compatibility, key rotation, policy enforcement, revocation, log retention and independent recovery must be validated before any activation. The private hostname and provider account configuration remain pending Owner decisions.
