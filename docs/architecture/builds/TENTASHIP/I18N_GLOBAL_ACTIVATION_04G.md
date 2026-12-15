# I18N-GLOBAL-ACTIVATION-04G — final closure

Tracks #912. The final closure validator audits evidence completeness without changing registry, deployment state, or issue status. It is intentionally blocked until all 16 intended interface languages are actually enabled in the reviewed checkout.

## Required record

Prepare a JSON record from actual evidence using the following structure. No synthetic evidence is valid for actual closure.

- commit: exact release SHA.
- activeLocales: all 16 intended locale codes; revisions: map of the 12 priority locale codes to approved catalogue revisions.
- ci: exact commit, decision "passed", evidence reference to the full hosted CI record.
- authorization: exact commit, decision "authorize-release", explicit owner evidence reference.
- staging and production: each contains deployment, publicSmoke, roles and checks.
- deployment: exact commit, decision "passed", evidence; workers keyed by api, web and cashier, each containing exact commit, version and evidence.
- publicSmoke: exact commit, decision "passed", evidence and report from the deployed smoke command.
- roles: customer, business-owner, manager, cashier and platform-admin, each mapped to all 16 locales with exact commit, decision "passed" and evidence. Use approved synthetic identities; do not exercise real financial operations or access real customers.
- checks: preference-persistence, protected-content-fallback, mobile-rtl, day-night, pwa, cashier-isolation and no-preview-leakage; each with exact commit, decision "passed" and evidence.
- rollback: exact release commit, previousCommit, decision "passed", evidence of a safe rehearsal.
- defects: inventory of defects with id, status "closed" and supporting evidence. An empty inventory requires independent verification that none remain.
- handover: exact commit, accountable owner and evidence of operational handover.

Run on the clean reviewed release checkout:

```sh
node --experimental-strip-types apps/web/scripts/i18n-release-closure.mjs /secure/path/closure-record.json
```

A nonzero exit identifies missing or inconsistent evidence. A successful structural audit is NOT authorization or independent verification of the referenced evidence. Verify all references against authoritative sources, including deployment identities and exact revisions, before accepting institutional handover and closing #912. An independently reviewed partial release may be useful but must not be described as completion of the 16-language target.

## Outstanding conditions

Authentic language reviews and approved activation records, final exact-head CI, staging acceptance, authorized production deployment, post-deployment acceptance and rollback evidence remain required. No release, closure or handover is asserted by this change.
