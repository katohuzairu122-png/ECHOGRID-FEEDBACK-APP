# LEGAL-CENTER-01I — Translation approval status and contextual legal links

Status: implemented; tested locally (see Verification); not CI verified; not merged; not deployed; not activated. Browser acceptance of these two surfaces is LC-01J. No legal text is published, translated or approved here.

## Scope (Owner: "Authorize LC-01I"; scope chosen: register scope plus the business post composer)
Register definition: i18n, per-language translation approval status, governing-version notice, contextual links.

## Already in place (unchanged)
- Governing-version fallback: a non-English version counts only with its own recorded approval; otherwise the English governing text is shown with a notice naming both languages (01B).
- Acceptance-time links and records: registration (01D), loyalty join (01E), Community joining (01F), Business Services Agreement and B2B status (01G), preferences (01H).

## Added
1. **Translation status panel** on `/legal/[slug]`: for en/fr/es/ar, English is shown as the governing text; another language is shown as "Approved translation available" only when the public index carries that published version's recorded `translationStatus: approved` for the same jurisdiction; anything else (absent, unapproved, other jurisdiction) is "No approved translation. The English text governs." Nothing is inferred.
2. **API (additive)**: `GET /public/legal` index entries now include `translationStatus` per published row. This is a field the public per-version projection already exposes; no new data and no migration.
3. **Contextual links** (`LegalContextLink`, a plain link: it records, gates and implies nothing): Community Standards under the business Community post composer; Privacy Policy on the customer feedback form near the optional contact details (the existing `/privacy` page, the same fallback the footer uses).
4. i18n: 7 keys under `legal.translations` / `legal.context` in en/fr/es/ar, plus unapproved offline drafts for the 12 priority locales (`batches/b6g.json`). Language names are shown in their own script and are not translated.

## Not in this block
- Legal Center link in the workspace footer shown in the Owner's screenshot (the shared `AppFooter` already links it; that screenshot's footer shows older links, so it is most likely a not-yet-deployed build; not verified).
- Surfaces beyond the two above (business survey management has no customer-facing legal moment).
- Browser acceptance, hosted CI and the production readiness checklist: LC-01J.

## Verification
API integration `legal-document-governance` 13/13 (index states the French approval); web: 5 new tests, existing feedback, Community and legal suites pass; `tsc`, ESLint and the i18n gate clean.
