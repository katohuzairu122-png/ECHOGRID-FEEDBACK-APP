# I18N-D01 — Additional languages: publication runbook

**Historical record.** The 2026-12-06 [I18N-GLOBAL publication plan](I18N_GLOBAL_PUBLICATION_PLAN.md) supersedes this roadmap and its earlier codes. Its descriptions of I18N-D01 represent the state at that time.

Status: **PARTIALLY IMPLEMENTED.** The approved list, direction handling and a publication gate are in code. **No new language is published**, because none has a complete, reviewed translation set. This is deliberate (Owner ruling: do not publish incomplete translations or unapproved legal translations).

Approved additional languages: Swahili `sw`, Luganda `lg`, Portuguese `pt`, German `de`, Italian `it`, Hindi `hi`, Urdu `ur`, Tagalog `tl`, Turkish `tr`, Mandarin Chinese `zh`, Hausa `ha`, Yoruba `yo`. RTL: Arabic (existing) and Urdu.

## Why a gate, not a list change
`SUPPORTED_LOCALES` drives the API contract (`localeSchema`), the business/customer language selectors and several database CHECK constraints. Adding a tag without translations would produce a half-localised product (correct number formats, English text) and a database rejection for any tag the constraint does not list.

## What is implemented
- `packages/shared-types/src/i18n.ts`: `APPROVED_ADDITIONAL_LOCALES`, `APPROVED_ADDITIONAL_LOCALE_LABELS` (native names), `RTL_LOCALES`, `isRtlLocale`, `textDirection`. `SUPPORTED_LOCALES` is unchanged (`en es fr ar`).
- `apps/web/src/app/layout.tsx`: document `dir` comes from `textDirection(locale)` (was a single `ar` check), so Urdu is right-to-left the moment it is published.
- `apps/web/src/i18n/locale-parity.test.ts`: now derives its locale list from `SUPPORTED_LOCALES`; a newly published language is held to exact key and ICU-argument parity with English.
- `apps/web/src/i18n/locale-publication.test.ts`: the approved languages are rejected by the contract until published, and no partial `messages/<locale>` directory may exist for an unpublished language.

## Persistence constraints that must be widened together (separately authorised migration)
Locale values are enforced in the database by CHECK constraints (found by search, not exhaustive until the migration is authored):
`businesses_default_locale_check`, `customers_preferred_locale_check` (migration 0067), `users` locale pattern (`db/schema/users.ts`), `network_rev_locale` (`network-posts.ts`), `business_category_translations_locale` and `business_profile_revision_translations_locale` (`business-profiles.ts`, `PROFILE_LOCALES`), plus `community/community-terms-authority.ts`. No migration was authored or applied here (rule: no shared-database migration without the Owner's instruction; `docs/MIGRATION-GOVERNANCE.md`).

## Publication steps per language (or per batch)
1. Complete `messages/<locale>/*.json` for all 14 namespaces with every key and every ICU argument of English (professional or native-speaker reviewed; machine drafts are not publishable).
2. Legal and consent text: **excluded** until an approved legal translation exists for that language; the language may ship only if those namespaces fall back to an approved text, which needs an Owner decision.
3. Add the tag to `SUPPORTED_LOCALES` and `LOCALE_LABELS`; add its regional formats (`formats.ts`, `regional-formats.test.ts`).
4. Author and review the CHECK-constraint migration (additive widening); apply to staging only on the Owner's instruction, then production likewise.
5. Browser acceptance in the new language, including RTL layout for Urdu at 360, 768 and 1440 px.

## Effort and risk
About 190 KB of English source text per language (about 2.3 MB across twelve). This is a translation programme, not a code change; sequence by market priority (Owner to rank).
