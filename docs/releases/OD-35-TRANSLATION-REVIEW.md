# OD-35 — Translation quality review (findings)

Scope: Spanish, French and Arabic interface copy (`apps/web/messages/{es,fr,ar}`, 14 namespaces, 3,713 keys per locale). Legal documents and consent translations are OUT of scope and remain under separate approval.

**Certification statement:** this review is automated and AI-assisted. NO native-speaker or professional-translator review has occurred. No copy may be described as natively reviewed or certified until that happens. Human linguistic review does not block unrelated development.

## Method (repeatable: `node apps/web/scripts/i18n-review.mjs`, guarded in CI by `src/i18n-review.test.ts`)
Key parity vs English; empty values; ICU argument-name parity (plural/select branch text is translated and not compared); rich-text tag parity; strings identical to English; brand-name presence; Latin text inside Arabic; certification claims; legal/consent key listing (26 keys flagged, not reviewed). Plus a code scan for physical-direction utilities that break right-to-left layouts.

## Results
| Check | es | fr | ar |
|---|---|---|---|
| Missing / extra keys, empty values | 0 | 0 | 0 |
| ICU argument / tag mismatches | 0 | 0 | 0 |
| Certification claims in copy | 0 | 0 | 0 |
| Untranslated English before this change | 50 | 124 | 35 |
| Untranslated English after this change | 28 | 102 | 13 |

Fixed: `loyalty.kioskTerminals.register.*` and `revoke.*` (19 keys per locale) were English-only in es/fr/ar; translated using each locale's existing terminology (terminal / borne / جهاز; sucursal / succursale / فرع). AI-assisted, not native-reviewed.

Remaining identical-to-English strings were reviewed by category and are acceptable: product/platform names (Instagram, TikTok, Tentaship Shuffle/Drops), language endonyms, loan words and cognates in French (Messages, Participation, Notifications, Menu, Points, Active…), and `pts` abbreviations. Native review should still confirm the French cognates and `pts`.

## Right-to-left and layout fixes (code)
Physical-direction classes replaced with logical ones so Arabic mirrors correctly: table headers/cells `text-left/right` → `text-start/end` (purchases table, notification preference forms, cashier activity, cashier account); list indents `pl-5/pl-6` → `ps-5/ps-6` (cashier page, legal pages; previously bullets overflowed on the wrong side in RTL); dialog scrollbar padding `pr-1` → `pe-1`; switch thumb now starts on the inline start and moves the correct way in RTL. Web unit suite: 241 files / 1,917 tests pass. Browser screenshots of Arabic pages were NOT taken in this block.

## Open findings for the Owner (not changed: brand naming is BRAND-01 territory)
1. Arabic transliterates the brand two ways: «إيكو غريد» (6 uses) and «إيكو جريد» (2 uses). Pick one spelling or keep the Latin name.
2. In Arabic, strings whose English source says "Tentaship" (landing.marketing.home, loyalty.customer.community.eyebrow, others) still say Echo Grid; es/fr omit the brand in `landing.marketing.process.title` only because the sentence is split across `title`/`accent` (verified fine) and in `loyalty.customer.joinHub.platformBody` where the brand is dropped by design.
3. English `common.tentashipCampaign.status.draft` reads "Active" in every locale; looks like a source-label bug (status key `draft`). Needs a product decision.
4. Arabic cashier install steps mix Latin device/browser names (Chrome, Safari, iPhone); acceptable, native check advised.
5. Legal/consent keys (26) await separate approval.
