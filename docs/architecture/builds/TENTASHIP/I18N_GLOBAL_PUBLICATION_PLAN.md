# I18N-GLOBAL-01..20: controlled language expansion

Owner authorization: 2026-12-06, global internationalization directive and approval to begin Batch 1 and follow-up to proceed with Batch 2. Batch 2 baseline `d2f6183`. The authoritative shared registry is `packages/shared-types/src/locale-registry.ts`. It contains 40 canonical entries. Active/available interface choices remain English, Spanish, French and Arabic. The other 36 are registered but not available or valid API preference values. Twelve have partial, AI-assisted entry, sign-in, registration, email confirmation and account-recovery drafts; none of the 36 is fully translated or linguistically approved. Existing locale bundles are not evidence of independent native-language review.

| Batch | Scope | Status |
|---|---|---|
| 1 | Central registry, stabilize English/Spanish/French/Arabic, safe per-locale loading and preference handling, searchable selector on public/customer surfaces | Merged by the Owner in PR #799; no release performed by this work |
| 2 | Hindi, Urdu, Filipino, Bengali, Swahili, Luganda, Turkish, German, Portuguese, Russian, Indonesian and Simplified Chinese | Two slices: 51 entry and sign-in strings drafted per locale; automated review and isolated render only. Full translation, linguistic review and functional browser acceptance pending. |
| 3 | 28 languages technically validated | Later batch; no new publication |
| 4 | Complete initial 40 languages | Later batch; no new publication |

`fil`, `zh-Hans` and `zh-Hant` are catalogue codes. Historical `tl` and `zh` were never accepted persisted choices; they do not become runtime aliases. The existing four API values, locale order, default, staff business defaults, cashier behavior and business timezone/currency remain unchanged. The visitor cookie and authenticated customer preference use existing stores. An authenticated write must succeed before the selector reports success, so a stale account preference cannot silently undo the selection. Work on independent staff, cashier and administrator preferences still needs reconciliation of the existing authoritative preference paths; there is no new store here.

## Batch 2: offline entry, sign-in, registration, email verification and recovery review

The drafts at `apps/web/localization-drafts/batch-2-entry` cover all current keys in `common.language`, `auth.loginChooser`, `auth.accountChooser`, `auth.login`, `auth.signup`, `auth.chooser`, `auth.forgotPassword` and `auth.resetPassword` for each of the twelve languages. PR #800 merged the first 51 strings per locale. The third slice adds 49 strings per locale (588 new strings) for the registration choice, business registration, and password recovery. That is 100 of 4,290 English source strings per locale at baseline `e9d5de7` (1,200 draft strings total). The validator preserves the source password-length and link-lifetime values in the drafted copy. No translated legal documents, verification/recovery email templates, role-specific customer registration forms, or authenticated screens are covered by that third slice. The draft path is deliberately outside the next-intl message loader. The registry still marks these twelve `translation-in-development`, not technically validated or available.

The fourth slice, based on `fbf3697` (#801 merged), adds all 88 keys from `loyalty.customer.emailAuth` (37) and `loyalty.customer.accountRecovery` (51) per language, for 1,056 additions and 2,256 draft strings total (188 of 4,290 per language). It covers customer email sign-in, signup and email-confirmation screens; verification and failure states; and recovery identity, two independent factors, security hold, reset, cancellation and backup-code settings. Explicit checks cover the live-source placeholder names, the two non-interactive legal-label bindings and the 15-minute confirmation copy. Business email verification outside these namespaces, provider email bodies, phone-only sign-in, actual legal documents, other authenticated surfaces and native-language acceptance remain outside this slice. No runtime loader, preference or activation changes.

The fifth slice completes draft coverage of the remaining customer entry and membership namespaces selected for this pass: `loyalty.customer.login` (10), `phoneVerify` (25), `joinHub` (21), `invite` (24) and `join` (4). Adds 84 keys per locale (1,008 across 12), bringing cumulative coverage to 272 of 4,290 keys per locale (3,264 draft strings) including the fourth slice in #802. It covers SMS sign-in, phone verification, business discovery and QR enrollment instructions, invitations, and explicit membership consent. Validators preserve country-code examples, the 10-minute verification copy, and interpolated phone, business and branch names. Consent copy is not a localized or newly approved legal instrument. Raw errors from the existing SMS sign-in route, the wider QR dashboard/check-in interface, provider messages, authenticated workspaces and native review are outside this change. No new languages are available.

From the repository root, run:

```sh
node --experimental-strip-types apps/web/scripts/i18n-batch2-drafts.mjs
# Optional: create a new local HTML file for review; does not overwrite existing files.
node --experimental-strip-types apps/web/scripts/i18n-batch2-drafts.mjs /tmp/tentaship-entry-review.html
```

The tool checks the English source snapshot, exact key sets, appropriate script, brand spelling, numeric copy and unexpected English carry-over. Plain text is the default. The current customer messages use only explicitly named simple placeholders and two paired rich-text label tags. Any other ICU syntax or markup requires a separately validated expansion. The offline review renders those tags as emphasis and substitutes clearly labeled sample values, not runtime values. Phone and date samples are isolated left-to-right; names have independent bidirectional context. The HTML specimen has no real sign-in actions, public route, provider requests or persistence; checking it in Chromium is not application browser acceptance. Independent linguistic review is still pending for all twelve; Portuguese is a neutral catalogue tag with an initial PT-PT-oriented draft, to reconcile with regional copy before publication.

## Full-app draft completion gate for the twelve priority locales

The Owner requested full-app coverage in one new pull request. Track completion against the current source, not the preceding onboarding milestone. Use:

```sh
node --experimental-strip-types apps/web/scripts/i18n-batch2-drafts.mjs --coverage /tmp/tentaship-i18n-coverage.json
node --experimental-strip-types apps/web/scripts/i18n-batch2-drafts.mjs --require-complete
```

The report counts real, validated draft keys per locale and per namespace; structured gaps are flagged separately. At this baseline it reports 3,264 of 51,480 required translations and 48,216 outstanding. The completion command intentionally exits nonzero until coverage is complete. Coverage alone is not publication readiness. Reconcile visible strings outside the message catalogue, provider templates and legal approval separately; validate any new structured shapes before admitting them, run native review and route acceptance, and keep publication opt-in.

## Future publication checklist

1. Translate every required namespace, verify ICU parsing, arguments, pluralization, link/token preservation and untranslated-value review. Do not place drafts in the runtime messages tree or make them selectable. Keep customer messages, listings, posts and other original content untouched; do not send them to a provider. No binding publication of unapproved legal translations; language choice never changes accepted document versions.
2. Audit business defaults, customer preferences, users, network revision metadata, profile/category translations, approved legal/notification templates and API validation. Existing four-value constraints include `businesses_default_locale_check`, `customers_preferred_locale_check`, `business_category_translations_locale` and `business_profile_revision_translations_locale`; also review `network_rev_locale` and `community_customer_rev_locale`, which govern content language separately. At the Batch 2 baseline `users` has no personal locale column; do not assume one or tie the default to a business write. Inspect storage widths/constraints before using script tags. Do not widen content or policy locale domains merely because interface translation expands. Batch 1 needs no migration. Before enabling additional values, author and replay any additive widening separately on disposable PostgreSQL; no shared migration without Owner approval.
3. Complete independent linguistic review and confirm appropriate licensed font fallback, shaping and contrast. Test localized layouts and tasks on desktop/mobile/tablet in both appearance modes. Verify language doesn't change business country, currency, timezone, subscription, entitlements, or telephone country defaults.
4. Accept exact-head CI and confirm that the review branch loads only the selected locale's server message namespaces. Verify locale/cookie persistence, RTL, the four existing locale contracts, and targeted functional acceptance for each new language. Separate the readiness decision from Owner approval to activate or deploy. Catalogue metadata alone is not performance measurement, linguistic review or production acceptance.
