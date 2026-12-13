# GOV-ENG-01/02 — Foundation evidence and technical access runbook

Status: constitution drafted; offline registry implemented; tests authored, execution and exact-head CI pending. No live provider ownership, access, service health or recovery evidence is inferred from source.

## Operator commands (local repository)

From the repository root:

```sh
pnpm --filter @echo-grid-feedback/api exec tsx scripts/acceptance/engineering/technical-registry.ts
pnpm --filter @echo-grid-feedback/api exec vitest run scripts/acceptance/engineering/technical-registry.test.ts
```

The first command reports fixed, source-relative service paths and whether they exist, exits nonzero on missing/unavailable evidence, and explicitly marks environment, operational health, provider ownership and recovery unverified. It reads no source contents, environment credentials or databases, and invokes no provider API. The API unit-test workflow already includes scripts/acceptance/**/*.test.ts.

## Independent access inventory (manual verification required)

| Control | Provider destination | Evidence to record without secrets |
| --- | --- | --- |
| Source and release | GitHub repository and organization settings | Authorized owners, recovery path, branch rules, release approvers |
| Runtime and DNS | Cloudflare dashboard | Account custodian, deployed Worker/environment, access policy, scoped tokens metadata |
| Database | Neon console | Project/environment mapping, database roles, branch identity, recovery retention and isolated restore evidence |
| Payments | Stripe dashboard | Account custodian, live/test separation, access roles and approved verifier ownership |
| Local development | Authorized checkout and secure credential storage | Maintainer role, approved access and revocation procedure |

Do not record passwords, tokens, database URLs, recovery codes, raw customer data, or screenshots containing these values. Owner verifies access separately through each provider, using independent MFA and secure recovery custody. Missing or stale evidence must remain unknown; no provider modifications are authorized.

## First-slice acceptance

Registry covers 15 source components and supplies a deterministic machine-readable inventory. Negative tests cover absent paths, failure redaction, unknown live state and no authorization. Constitutional rules are a draft; reconcile existing ACCESS-MODEL, legal, official publishing and release rulings before ratification. GOV-ENG-02 remains partially implemented until independent account ownership and environment/recovery evidence is verified. GOV-ENG-03 must establish independent engineering identity and server-side authorization before any private runtime interface or provider adapter is exposed.
