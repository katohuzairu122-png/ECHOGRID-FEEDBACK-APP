# I18N-GLOBAL-01..20: controlled language expansion

Owner authorization: 2026-12-06, global internationalization directive and approval to begin Batch 1 and follow-up to proceed with Batch 2. Batch 2 baseline `d2f6183`. The authoritative shared registry is `packages/shared-types/src/locale-registry.ts`. It contains 40 canonical entries. Active/available interface choices remain English, Spanish, French and Arabic. The other 36 are registered but not available or valid API preference values. Twelve have partial, AI-assisted entry and sign-in drafts; none of the 36 is fully translated or linguistically approved. Existing locale bundles are not evidence of independent native-language review.

| Batch | Scope | Status |
|---|---|---|
| 1 | Central registry, stabilize English/Spanish/French/Arabic, safe per-locale loading and preference handling, searchable selector on public/customer surfaces | Merged by the Owner in PR #799; no release performed by this work |
| 2 | Hindi, Urdu, Filipino, Bengali, Swahili, Luganda, Turkish, German, Portuguese, Russian, Indonesian and Simplified Chinese | Two slices: 51 entry and sign-in strings drafted per locale; automated review and isolated render only. Full translation, linguistic review and functional browser acceptance pending. |
| 3 | 28 languages technically validated | Later batch; no new publication |
| 4 | Complete initial 40 languages | Later batch; no new publication |

`fil`, `zh-Hans` and `zh-Hant` are catalogue codes. Historical `tl` and `zh` were never accepted persisted choices; they do not become runtime aliases. The existing four API values, locale order, default, staff business defaults, cashier behavior and business timezone/currency remain unchanged. The visitor cookie and authenticated customer preference use existing stores. An authenticated write must succeed before the selector reports success, so a stale account preference cannot silently undo the selection. Work on independent staff, cashier and administrator preferences still needs reconciliation of the existing authoritative preference paths; there is no new store here.

## Batch 2: offline entry and sign-in review

The drafts at `apps/web/localization-drafts/batch-2-entry` cover all current keys in `common.language`, `auth.loginChooser`, `auth.accountChooser`, and `auth.login` for each of the twelve languages. That is 51 of 4,290 English source strings per locale as of this baseline (612 draft strings total). The second slice adds 29 strings per locale for sign-in fields, buttons, accessibility copy, and error states (348 new strings). Draft policy link labels are not legal translations. Registration, password recovery, authenticated screens, communications and actual policy documents are not covered here. The draft path is deliberately outside the next-intl message loader. The registry marks these twelve `translation-in-development`, not technically validated or available.

From the repository root, run:

```sh
node --experimental-strip-types apps/web/scripts/i18n-batch2-drafts.mjs
# Optional: create a new local HTML file for review; does not overwrite existing files.
node --experimental-strip-types apps/web/scripts/i18n-batch2-drafts.mjs /tmp/tentaship-entry-review.html
```

The tool checks the current English source against the locked source snapshot, exact key sets, plain text without markup or ICU, scripts, product spelling and unchanged English. This plain-text guard is intentionally strict for these three namespaces. Expand validation to parse ICU and preserve placeholders before adding dynamic messages. The HTML specimen has no real sign-in actions, public route, provider requests or persistence; checking it in Chromium is not application browser acceptance. Independent linguistic review is still pending for all twelve; Portuguese is a neutral catalogue tag with an initial PT-PT-oriented draft, to reconcile with regional copy before publication.

## Future publication checklist

1. Translate every required namespace, verify ICU parsing, arguments, pluralization, link/token preservation and untranslated-value review. Do not place drafts in the runtime messages tree or make them selectable. Keep customer messages, listings, posts and other original content untouched; do not send them to a provider. No binding publication of unapproved legal translations; language choice never changes accepted document versions.
2. Audit business defaults, customer preferences, users, network revision metadata, profile/category translations, approved legal/notification templates and API validation. Existing four-value constraints include `businesses_default_locale_check`, `customers_preferred_locale_check`, `business_category_translations_locale` and `business_profile_revision_translations_locale`; also review `network_rev_locale` and `community_customer_rev_locale`, which govern content language separately. At the Batch 2 baseline `users` has no personal locale column; do not assume one or tie the default to a business write. Inspect storage widths/constraints before using script tags. Do not widen content or policy locale domains merely because interface translation expands. Batch 1 needs no migration. Before enabling additional values, author and replay any additive widening separately on disposable PostgreSQL; no shared migration without Owner approval.
3. Complete independent linguistic review and confirm appropriate licensed font fallback, shaping and contrast. Test localized layouts and tasks on desktop/mobile/tablet in both appearance modes. Verify language doesn't change business country, currency, timezone, subscription, entitlements, or telephone country defaults.
4. Accept exact-head CI and confirm that the review branch loads only the selected locale's server message namespaces. Verify locale/cookie persistence, RTL, the four existing locale contracts, and targeted functional acceptance for each new language. Separate the readiness decision from Owner approval to activate or deploy. Catalogue metadata alone is not performance measurement, linguistic review or production acceptance.
