# MASTER-04 — Internationalization completion and offline QA framework

Status words (strict): implemented, tested. Nothing here is CI verified, merged, deployed, activated or accepted.

## Purpose and scope
Human translation review is no longer a development-stage blocker (Owner, TENTASHIP-OD-MASTER-04). This record defines the alternative automated QA framework and states exactly what it does and does not prove.

## Framework (`apps/web/scripts/i18n-quality-framework.mjs`, gate `apps/web/src/i18n/quality-framework.test.ts`)
Run: `node scripts/i18n-quality-framework.mjs [--json out] [--locale xx]` (from `apps/web`); exit 1 on any missing key or blocking error.

| Owner QA step | Coverage |
|---|---|
| 1 AI generation | Existing drafting pipeline (`localization-drafts/*`); 12 locales AI_TRANSLATED |
| 2 Independent AI validation | I18N-GOV-02B contract exists. **No independent validation run has been performed; no AI_VALIDATED record exists.** A same-family self-review does not qualify |
| 3 Terminology consistency | Variant detection for ten core terms (reported as informational, per locale) |
| 4 Missing-translation detection | Missing/extra/empty keys; unchanged-from-English unless allow-listed |
| 5 Placeholder integrity | ICU argument parity (plural/select branches handled), markup tags, number parity, brand preservation |
| 6 Grammar/spelling | Heuristics only (whitespace, repeated words, punctuation spacing, bracket balance, script presence). Not a grammar assessment |
| 7 RTL | Bidi-control balance and script checks here; layout verified by the existing Chromium/axe acceptance (I18N-GOV-02I) |
| 8 Browser acceptance | Existing I18N-GOV-02I suites (16 languages) |
| 9 User corrections | Existing Report an Issue panel (QUALITY-01) |
| 10 Admin workflow | Existing translation correction workflow and `/platform/translation-governance` (02E/02F); user reports never overwrite authoritative text |

## Result (2026-12-18)
15 non-English catalogues: 6160 keys each, 0 missing, 0 extra, 0 blocking errors. Warnings (identical-to-English candidates, stylistic heuristics) and term variants are informational and are listed by the JSON output; they are triage input, not defects by themselves.

Defect fixed: Arabic strings still named the retired "Echo Grid" where the English source names Tentaship (`businessCommunity.intro`, `status.description`, `about.title`, `about.what.body`, `landing.marketing.home`, `landing.marketing.process.accent`, `loyalty.customer.community.eyebrow`). Aligned to the English source only; no identifier, logo or legal reference changed (BRAND-01 untouched).

## Honesty boundary
The framework is syntactic and structural. It is not a semantic review, never creates an AI_VALIDATED, community-reviewed or professionally-reviewed classification, and does not change any locale's readiness. All 12 drafted locales remain AI_TRANSLATED.

## Risks and follow-up
Independent AI validation per locale (packet tool `scripts/i18n-validation-packet.mjs`) remains to be run with a genuinely independent model or tool before any AI_VALIDATED record is written.
