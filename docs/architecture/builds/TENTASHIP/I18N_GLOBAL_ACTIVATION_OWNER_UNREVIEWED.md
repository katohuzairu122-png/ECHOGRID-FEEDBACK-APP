# I18N global activation: Owner-activated unreviewed drafts (15 Dec 2026)

Tracks #912. On 15 Dec 2026 the Owner decided to publish the 12 priority interface languages (hi, ur, fil, bn, sw, lg, tr, de, pt, ru, id, zh-Hans) live now, without the qualified linguistic review that gate 04C requires. This change records that decision; it does not claim a review.

## What changes

- `RELEASE_APPROVALS` in `packages/shared-types/src/locale-registry.ts` gets one record per language, bound to the exact 04C packet revision generated from main `a4def7518686b28dfdbc8661e2ba58aa79ea591d`.
- Each record's linguistic part is an explicit Owner waiver (`owner-activated-unreviewed-ai-draft`), not a reviewer. `isLocaleReleaseApproved` accepts either a named review or this waiver; every other condition (exact revision, technical evidence, active Owner authorization) is unchanged.
- `isLocaleLinguisticallyReviewed` is false for a waiver, and the registry reports readiness `owner-activated-unreviewed` instead of `approved`.
- Offline shell copy for the 12 languages is added as unreviewed drafts and both static shells are regenerated.

## What does not change

- en, es, fr, ar stay as they were.
- Legal, consent and Community content keep their governing locales (`resolveExistingContentLocale`), and protected governing copy stays English in every draft.
- No database migration: 0167 already allows all 16 codes on staging and production (verified 15 Dec 2026).
- Financial activation stays NO-GO.
- The 190 hard-coded English strings outside the catalogue (Block H) stay English.

## Known limits

- The translations are AI drafts. Wrong or awkward wording reaches real users until a qualified review replaces the waiver.
- Any edit to an English catalogue file or a draft shard changes the revision and fails CI until the record is renewed.

## Later review

Run 04C/04D as written for any language. A completed review replaces that language's waiver with a reviewer record on the new revision.

## Rollback

Remove the affected records from `RELEASE_APPROVALS`, regenerate the offline shells, and redeploy through the normal release process. Stored preferences for disabled languages resolve to English by existing fallback; new writes are rejected. Do not edit customer records to roll back.
