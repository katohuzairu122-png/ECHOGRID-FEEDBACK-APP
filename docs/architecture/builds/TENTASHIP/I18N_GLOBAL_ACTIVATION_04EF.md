# I18N-GLOBAL-ACTIVATION-04E/F

Tracks #912. No new deployment authority or workflow is introduced. The deployed smoke script is a bounded anonymous GET check and does not verify the deployed commit, authenticated user experience, translation quality, or installed PWA behaviour.

## 04E — staging acceptance

Require a genuine reviewed activation registry change, exact-head green CI, merged reviewed main SHA, staging authorization, and staging migration verification through the existing release process. Use the existing Deploy staging workflow with the exact SHA and DEPLOY_STAGING confirmation. Record API, web and cashier deployment versions from authoritative deployment records; do not infer versions from HTTP 200.

On the exact candidate checkout run:

```sh
node --experimental-strip-types apps/web/scripts/i18n-deployed-smoke.mjs staging
```

The script checks landing and staff sign-in HTML language/direction for every intended locale, including inactive fallback, plus an invalid cookie. It sends no credentials or write requests. A successful report is public smoke evidence only.

Use dedicated staging test accounts for customer, business owner, manager, cashier and platform admin acceptance. Record exact candidate SHA, locale, role, route, expected and observed behaviour, evidence reference and pass/fail for each journey. Include preference persistence, authentication/recovery, loyalty operations (synthetic only), B2B, messaging, media, legal fallback, RTL mobile layout, Day/Night, desktop and PWA. Verify cashier origin isolation and no preview leakage. No real customer or financial operations. Require explicit closure of failures and rerun after changes.

## 04F — production activation

Only after genuine approvals, final candidate green CI, staging acceptance and owner release authorization. Use the existing Deploy production workflow with exact reviewed current main SHA and DEPLOY_PRODUCTION_RELEASE confirmation; independent protected-environment approvals remain required. Use the existing dedicated cashier production workflow when required. Do not dispatch migrations as a side effect. Verify actual deployment version identities and retain the previous validated versions for rollback.

From the same reviewed candidate checkout:

```sh
node --experimental-strip-types apps/web/scripts/i18n-deployed-smoke.mjs production
```

Run permitted synthetic account smoke under separately authorized production test identities, never real customer accounts. Verify release-enabled locales, disabled fallback, protected legal content, customer/staff boundaries, cashier and PWA. Stop rollout on unexpected behaviour; use existing release rollback procedures and verify both API and web compatibility. Rollback must not delete customer data or alter stored preferences. Do not mark 04E/F complete from offline tests or anonymous smoke alone.

## Current boundary

No genuine linguistic approvals, deployment dispatch, shared environment change or live acceptance is supplied by this implementation. No activation is claimed.
