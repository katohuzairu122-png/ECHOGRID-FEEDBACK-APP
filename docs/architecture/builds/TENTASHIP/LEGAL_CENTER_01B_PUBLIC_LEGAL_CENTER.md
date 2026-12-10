# LEGAL-CENTER-01B — Public Legal Center

Status words are strict: implemented, tested, CI verified, merged, deployed, activated, accepted.

## Routes
| Route | Purpose |
|---|---|
| `/legal` | Index of the 14 documents; availability comes only from `GET /public/legal`. |
| `/legal/[slug]?jurisdiction=` | The currently published version for the visitor's language (governing-language fallback with notice). |
| `/legal/[slug]/history` | Every published and superseded version with the period each was effective. |
| `/legal/[slug]/versions/[id]` | One exact version, by id. |
| `/legal/[slug]/versions/[id]/download` | `.txt` of exactly that version (own title, metadata, digest, text). |

`/legal` and `/legal/*` are public in `middleware.ts` (exact `/legal` or `/legal/` prefix). `/terms`, `/privacy`, `/cookies`, `/refunds` are unchanged and remain the current fallback; they are not treated as lawyer-approved.

## Rules implemented
- Only the LC-01A public API is read. A draft, in-review or approved-but-unpublished version is indistinguishable from "not found"; no new database slug or migration (0155 reused).
- No published version: the exact text "This legal document is not yet available. Tentaship is preparing the approved version." No dates, signatures or contacts are invented. The legal contact shows only when `LEGAL_CONTACT_EMAIL` is configured.
- A non-English version counts only with its own recorded translation approval; otherwise the English governing version is shown with a notice naming both languages.
- Legal text is rendered as plain text (headings `#`/`##`/`###`, `- ` lists, paragraphs), never as HTML.
- Footer: the shared `AppFooter` now links Legal Center, Terms, Privacy, Cookie Notice, Community Standards, Business Terms, Legal Contact. Terms/Privacy/Cookies keep pointing at the existing pages.
- Day/Night via the existing `data-ws-root` scope; logical (RTL-safe) utilities; translated interface strings in en/fr/es/ar (`messages/*/legal.json`, interface only: no legal text is translated or generated).

## Verification (see PR for CI)
- Unit/component: `src/lib/legal/legal-center.test.ts` (7), `src/app/legal/legal-center.pages.test.tsx` (16), middleware (+3 public paths). Full web suite 2,354 passed before the final copy tweak; targeted suites re-run after it (371 passed).
- Browser (Chromium, Playwright) against the local web app with a **stub public-legal API serving synthetic "TEST FIXTURE" text** — not the real API/database and no legal text: 28 checks passed (public access, render, unavailable state, version-matched download, historical version, 404s, legacy pages 200, Day and Night contrast, 375px no horizontal scroll, Arabic RTL, missing-translation notice). Screenshots were reviewed but are not committed.

## Lawyer-dependent / outstanding
All 14 texts, effective dates, jurisdiction scope, governing-language wording per jurisdiction, translation approvals, the legal contact address (`LEGAL_CONTACT_EMAIL`), and whether `/terms` `/privacy` `/cookies` should later redirect to the published documents. Landing-page and auth-page footers are separate components and were not changed (blocks LC-01D onward).

## Remaining blocks
LC-01C admin UI, 01D global acceptance, 01E programme consent, 01F Community bridge, 01G business/B2B acceptance, 01H preferences, 01I i18n/translation approval workflow, 01J browser acceptance, CI and readiness checklist.
