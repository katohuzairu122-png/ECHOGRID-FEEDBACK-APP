# Batch 2 Part B — offline draft translations (12 locales)

**Status: drafts, not approved translations. None of the 12 locales is published, selectable or loaded by the application.** Only English, Spanish, French and Arabic remain published. This folder is not imported by the application; only the offline tools and one vitest file read it.

## 1. Purpose and scope

Machine-assisted (AI) first drafts of the Tentaship catalogue copy for: `hi` Hindi, `ur` Urdu (RTL), `fil` Filipino, `bn` Bengali, `sw` Swahili, `lg` Luganda, `tr` Turkish, `de` German, `pt` Portuguese, `ru` Russian, `id` Indonesian, `zh-Hans` Simplified Chinese.

Catalogue: `apps/web/messages/en/{common,dashboard,branches,landing,platform}.json` = 1,420 source keys.

| Step | Keys |
|---|---:|
| Source keys in the five namespaces | 1,420 |
| Already drafted earlier in `../batch-2-entry` (not repeated here) | −38 |
| Owned by Dot (loyalty, feedback, analytics, notifications, Community), excluded | −30 |
| **In scope: drafted here, per locale** | **1,356** |
| Entries (1,356 × 12) | 16,272 |

| Namespace | Keys | Batches |
|---|---:|---|
| `common` | 138 | b1 (shared UI) |
| `dashboard` | 603 | b1 (47), b2 (556) |
| `branches` | 63 | b3 |
| `landing` | 297 | b4 |
| `platform` | 255 | b5 |

Four keys (`dashboard.surveys.responses.export*`, SURVEYS-EXPORT-01) were added after Part B merged, bringing the totals to 1,356 keys and 16,272 entries (batch `b2j`). Merged to `main`: b1 shared UI (#816) and b2 dashboard + b3 branches (#817, `371a505`). b4 landing and b5 platform: PR #818 (draft, open). The exact in-scope key list is `scope-manifest.json`; the exact English each draft was written against is `source.en.json`.

## 2. Ownership and exclusions

- The 30 Dot-owned keys are listed in `scope.mjs` (`DOT_OWNED`) and in the manifest (`dotOwnedExcluded`). They are not drafted and must not be edited here.
- Dot's code and the surrounding loyalty, feedback, analytics, notification and Business Community areas are untouched.
- `../batch-2-entry/*`, `apps/web/scripts/i18n-batch2-drafts.mjs` and the runtime loader are untouched.
- Copy that lives outside the catalogue is inventoried in `docs/architecture/builds/TENTASHIP/I18N_B2_B6_OUTSIDE_CATALOGUE_INVENTORY.md`.

## 3. Layout

| Path | Role |
|---|---|
| `batches/*.json` | Authoring source, one file per block (b1a … b5c). Edit these, never the shards |
| `{locale}.json` ×12 | Generated shards (flat dotted keys) |
| `source.en.json`, `scope-manifest.json` | Generated English snapshot and scope manifest |
| `invariant.json` | Strings allowed to equal English (see §5) |
| `scope.mjs` | Builds/validates the scope and detects English drift |
| `validate.mjs` | Draft validator and shard writer |
| `batch-2-claude.test.ts` | Vitest (7 tests) wrapping the validator |
| `inventory.mjs`, `outside-catalogue-inventory.json` | Outside-catalogue copy scan and its result |
| `preview.mjs`, `browser-check.mjs` | Offline specimen page and Playwright check |

## 4. Procedures

Run from `apps/web`.

```bash
node localization-drafts/batch-2-claude/validate.mjs            # validate batches; "out of sync" is expected until --write
node localization-drafts/batch-2-claude/validate.mjs --write    # regenerate the 12 shards and print coverage
node localization-drafts/batch-2-claude/scope.mjs --check       # fail if current English drifted from the snapshot
npx vitest run localization-drafts/batch-2-claude               # 7 tests
npx eslint localization-drafts/batch-2-claude
npx tsc --noEmit -p .
node localization-drafts/batch-2-claude/inventory.mjs out.json  # outside-catalogue scan
node localization-drafts/batch-2-claude/preview.mjs preview.html
node localization-drafts/batch-2-claude/browser-check.mjs preview.html shots/
```

The validator enforces, per locale and key: identical ICU arguments; the correct CLDR plural categories (`pt` has `many`; `ru` has `one/few/many/other`; `id` and `zh-Hans` have `other` only); equal numeric tokens (ASCII digits); preserved tokens (Tentaship, HTTPS, WhatsApp, QR, PDF, JPEG, PNG, WebP, MB, USB, SMS, PIN, ID, URL, Stripe, Instagram, Facebook, TikTok, X, LinkedIn, YouTube); the expected script (Devanagari, Arabic, Bengali, Cyrillic, Han, otherwise Latin); no bidi control characters; no markup absent from English; no English-identical value unless allow-listed; shards in sync with batches. Drift in English is caught by `scope.mjs --check`; re-translate affected keys and re-run `--write`.

Preserved by instruction: pricing and plan names (Free, Starter, Growth, Business, Enterprise), permissions, contractual wording, Tentaship branding (Tentaship Badges, Drops, Shuffle held verbatim), ICU arguments, rich-text tags, numeric units and links.

## 5. Allow-listed invariants

`invariant.json` holds 70 keys: 23 stay identical in every locale (brand, "UUID", feature names) and the rest list per-locale loanwords that are the normal word in that language (for example "Status" in de/pt/id, "Team" in de/fil, "Customer" in fil, "Menu"). **Native reviewers should confirm or replace each loanword.**

## 6. Offline browser check (2026-12-09)

`preview.mjs` renders ~50 specimens per locale (longest, ICU/plural and evenly spaced keys per namespace) with `lang`/`dir` per locale (`ur` = `rtl`) and Day/Night themes. `browser-check.mjs` ran Chromium at desktop 1280×800 and mobile 390×844, light and dark: 4 of 4 combinations PASS (12 sections, `ur` computed direction `rtl`, no horizontal overflow, no cell overflow, no unresolved ICU braces, no empty draft). Screenshots of `ur`, `hi` and `zh-Hans` were inspected by eye: Devanagari, Arabic-script and Han glyphs render, and Urdu is right-aligned. This verifies layout and rendering of specimens only; it is not a review of the translations, and it does not exercise the real application screens (the locales are not enabled there).

## 7. Review limitations (read before publishing any locale)

1. **All 12 locales are AI-assisted drafts.** No native speaker has reviewed any of them. "Draft" ≠ "approved".
2. **Luganda (`lg`) is low confidence** and needs a native translator, not a reviewer.
3. **Legal-adjacent copy needs counsel and native legal review:** consent, QR and data wording, "never pooled", verified business, impersonation, suspension/ban, verification decisions, billing and cancellation. Privacy, Terms, Refunds, Cookies and Support pages are not in the catalogue and are not translated (inventory).
4. **Brand review:** split headlines (title + accent) must read as one phrase; word order for `fil` ("Paano ang Tentaship" / "Gumagana") and `de` ("Wie Tentaship" / "funktioniert") needs checking. "Partner Program" is translated descriptively. "Business Network", "Branch" and "Customer" terminology is consistent but unconfirmed.
5. **Loanword allow-list** (§5) needs native sign-off.
6. **Live-route review is not done:** strings were not seen in the real screens with real data, truncation in narrow buttons, or with browser translation and system fonts. Publication also needs the existing locale-publication runbook (`I18N_D01_LOCALE_PUBLICATION_RUNBOOK.md`) and an Owner decision.
7. Numeric normalisation: digits are ASCII in every locale (including `ur`, `bn`, `hi`); local-digit preference is a review decision.
8. Hosted CI verifies these files and the tests, not the translation quality.
