# TENTASHIP-SURVEY-01A–J — Modular survey format engine (register)

Status words are strict: implemented, tested, CI verified, merged, deployed, activated, accepted. At the time of writing this block is **implemented** and **tested locally** only. It is not CI verified, merged, deployed, activated or accepted.

## Purpose and scope

Enhances the existing Tentaship Survey section (loyalty remains primary; this is not a standalone product or a Digital Commerce module). Adds seven independent survey formats on the one existing survey engine. No second engine, authentication or database was added. Existing surveys, versions, campaigns, participations and answers are untouched and keep working.

## Architecture

| Format id | Engine question type | Notes |
| --- | --- | --- |
| `multiple_choice` | `single_choice` | randomize option order |
| `yes_no` | `single_choice` (yes, no, optional not sure) | |
| `rating_scale` | `rating` | 2–10 points, step, end labels, numbers or stars (1 to 7 in steps of 1) |
| `open_ended` | `text` / `textarea` | short (≤300) or long, min/max length |
| `checklist` | `multi_choice` | min/max selections |
| `visual_reaction` | `single_choice` + `validation.symbols` | every symbol has a visible text label |
| `ranking` | `ranking` (new type) | ordered list; whole list or top N |

- Shared code: `packages/shared-types/src/survey-formats.ts` holds the format ids, versioned config schemas (`schemaVersion: 1`), the registry, `compileFormatConfig` (config → engine questions), `checkAnswer` (the single answer validator for legacy and format types) and `summarizeAnswers` (the analytics adapter).
- One primary format per survey, stored in `surveys.format` (null = legacy survey). The validated configuration is stored on the version (`survey_versions.format_config`, `format_schema_version`). For a format survey the server derives the engine questions from the configuration; a client cannot choose engine types, and a free-form question list is rejected (`SURVEY_FORMAT_CONFIG_REQUIRED`). A legacy survey rejects a configuration (`SURVEY_FORMAT_NOT_SET`).
- Participation: `assertAnswerValue` delegates to `checkAnswer`. Checklist answers are stored sorted; ranking answers keep their order. No change to the idempotency hash (a replay with the same key and a reordered ranking returns the first participation; accepted and noted).
- Analytics are computed from stored answers only (totals, distributions, rating mean/median, checklist per-respondent percentages with a note that they can exceed 100 %, ranking mean rank with the method stated, open-ended counts). No sentiment, no AI categorisation, no fabricated figures. The aggregate endpoint (`survey:view`) never carries respondent text: open-ended answers appear only under Responses (`survey:responses:view`).
- Web: format gallery with miniature previews, per-format editors, a live preview that renders the real respondent controls, respondent controls (`components/surveys/format-fields.tsx`), analytics views (`format-summary.tsx`). Four internal views: Overview, Create survey, My surveys, Insights; Templates, Distribution and Responses stay reachable as secondary links. No top-level navigation item was added. Legacy free-form mode and starter templates are preserved.
- Authorization and privacy are unchanged: `survey:view`, `survey:manage`, `survey:responses:view`; cashiers have none of them; tenant isolation is by business id on every query. No personal information is collected by the format layer. No loyalty points are granted, nothing is published to Community and no notification is sent by this block.

## Migration (requires the Owner's separate authorization)

`apps/api/drizzle/0195_survey_formats.sql` is additive: it widens the two question-type checks with `'ranking'`, adds three nullable columns and a format check. It was applied only to a throw-away local PostgreSQL 16 (`db:check` reports no drift). It has **not** been run against staging or production; the migration, staging deployment and production release are separate gates.

## Localization

All strings live in `loyalty.surveyFormats.*` (en, es, fr, ar). The 12 draft locales received machine drafts (`AI_TRANSLATED`, unreviewed, none activated); the review script scope, structured placeholders, source snapshot, counts and revision hashes were updated.

## Verification evidence (local)

- API: `tsc` clean; survey unit tests (format registry, config validation, answer validation, analytics adapter); survey integration tests against a local PostgreSQL 16 with the full migration history applied (format survey creation per format, invalid configuration, tenant isolation, answer validation, ranking analytics without identity).
- Web: `tsc` and `eslint --quiet` clean; unit tests for the respondent controls, preview, builder wizard and builder library; i18n suites and quality framework (0 errors).
- Browser (real Chromium, component fixtures, all 16 interface languages, 320 px, LTR/RTL): no overflow, no raw keys, gallery keyboard operation, ranking confirmation behaviour, axe WCAG 2.2 AA in Day and Night for a representative set. Automated only; no human screen-reader pass.

## Deferred (not built, by design)

Mixed-format surveys, conditional branching, AI-generated surveys, sentiment analysis, loyalty incentive automation, an "Other (please specify)" option and per-question helper/midpoint-label editing in the builder (the schema already allows helper and midLabel).
