# I18N-GOV-02: AI-assisted translation and community linguistic governance (foundation block)

Status: PARTIAL. Update (I18N-GOV-02 blocks B, C, E, F, I): validation intake tooling (02B, no record produced), 02C notice, 02E workflow, 02F workspace and 02I acceptance are implemented, tested locally, not CI verified, not merged, not activated; see `I18N_GOV_02_BLOCKS_B_C_E_F_I.md`. Original foundation text follows. Implemented in this block: 02A (classification model and its derivation), 02G (separation test), 02H (amendment of 04C, section 3), 02J (reconciliation, section 4). Designed only, NOT built: 02B record production, 02C, 02D, 02E, 02F, 02I (section 5). No migration, no shared database, no deployment, no activation. No language is classified above its evidence.

## 1. 02A classification (code: `packages/shared-types/src/translation-classification.ts`, tests: `apps/web/src/i18n/translation-classification.test.ts`)
| Class | Evidence required (all bound to the exact catalogue revision hash) |
|---|---|
| AI_TRANSLATED | A recorded release of a machine-drafted priority locale, including the Owner's recorded unreviewed activation of 15 Dec 2026 (the waiver stays in the registry unchanged and is never counted as a review) |
| AI_VALIDATED | An `AiValidationRecord`: named validator and version, date, all seven areas covered (accuracy, grammar, placeholders, plurals, currency/date/number formats, RTL, financial and security wording), zero open findings, evidence reference, and the literal flag `notNativeSpeakerCertification: true` |
| COMMUNITY_REVIEWED | A `CommunityReviewRecord` with at least `COMMUNITY_MIN_DISTINCT_REVIEWERS` distinct reviewers and an evidence reference. The number 2 is an ENGINEERING DEFAULT awaiting the Owner; the directive gives none |
| PROFESSIONALLY_REVIEWED | The existing qualified-review linguistic evidence (reviewer, evidence, exact revision). Highest class; unchanged |

Derivation is automatic and ordered PROFESSIONAL > COMMUNITY > AI_VALIDATED > AI_TRANSLATED. A record for another revision, another locale or with an open finding counts for nothing. Existing locales (en, es, fr, ar) are not classified. Historical waivers are preserved: `locale-registry.ts` records and revision hashes were not changed; one read-only helper (`getLocaleLinguisticBasis`) was added.

## 2. Evidence that exists today
`AI_VALIDATION_RECORDS` and `COMMUNITY_REVIEW_RECORDS` are EMPTY. No AI-assisted validation, community review or professional review has been performed or recorded for any locale. The automated structural gates (placeholders, ICU shape, numeric tokens, identity with English, completeness: `scope.mjs --check`, `validate.mjs`, `i18n-batch2-drafts --require-complete`) pass, but they are mechanical checks, not an AI-assisted linguistic validation and are not recorded as one.

## 3. 02H amendment of I18N-GLOBAL-ACTIVATION-04C (proposed text; applied as an addendum to that document)
Professional linguistic review becomes OPTIONAL for ordinary interface languages: navigation, labels, buttons, help text and operational copy. It stays MANDATORY wherever law or protected content requires it: legal, privacy, consent, financial and contractual text, and any wording the legal owner designates. An ordinary interface language may be released with a recorded class of AI_TRANSLATED or higher, with the Owner's activation record, and must show the translation acknowledgement notice (02C) once built. This does not change any existing activation: the 15 Dec 2026 Owner waiver stands as recorded.

## 4. 02J reconciliation (read from the registry, 2026-12-16)
| Locale | Class | Recorded revision |
|---|---|---|
| hi | AI_TRANSLATED | sha256:882147e74d9a… |
| ur | AI_TRANSLATED | sha256:64447a495f1e… |
| fil | AI_TRANSLATED | sha256:28840ddc6cc2… |
| bn | AI_TRANSLATED | sha256:e1e7e6c30f2c… |
| sw | AI_TRANSLATED | sha256:e509a06ad9da… |
| lg | AI_TRANSLATED | sha256:9815d7664116… |
| tr | AI_TRANSLATED | sha256:6c1e482b667c… |
| de | AI_TRANSLATED | sha256:df8ace97a86f… |
| pt | AI_TRANSLATED | sha256:8b8a0089bcb6… |
| ru | AI_TRANSLATED | sha256:ca9ad0de0b5a… |
| id | AI_TRANSLATED | sha256:f0e5724391c9… |
| zh-Hans | AI_TRANSLATED | sha256:f653f0f61ec5… |

All 12: Owner waiver recorded, no qualified review, no AI validation record, no community review. PCC readiness wording must therefore read "machine-drafted, unreviewed" for these 12 (consistent with PCC-19). Existing en, es, fr, ar: not classified here. The registers (`FOLLOW_UP_SCHEDULE.md`, `PCC_19_RELEASE_READINESS.md`) already say unreviewed and need no correction.

## 5. Designed, not built (each needs its own authorized block; 02C to 02F need a migration)
- **02B record production.** A validator run per locale over the exact catalogue revision (named model and version, all seven areas, findings listed), stored as an `AiValidationRecord` and feeding the class. It must be an independent pass, not the model that drafted the translation reviewing its own output as proof. Not run.
- **02C acknowledgement notice.** A versioned, localized notice recorded per acknowledgement: user or session reference, locale, notice version, timestamp; offers another language as the alternative; stored apart from marketing, Community and legal consents; the notice text itself is Owner/legal-approved copy. New table, route and a banner in 16 locales.
> Update (QUALITY-01 batch 3): 02D is PARTIAL (optional text identifier for wording reports, catalogue revision and app version added server-side, shown in the PCC detail). Not CI verified, not merged. See `QUALITY_01_BATCH_3_TRANSLATION_CONTEXT_ACCEPTANCE.md`.
- **02D feedback.** A "report a translation" action for customers, business users, cashiers and platform staff with no private data in the payload (key path, locale, revision, optional suggestion text screened as user content). Shares the QUALITY-01 panel.
- **02E workflow.** REPORTED, VALIDATION, REVIEW, APPROVED, CORRECTED, RELEASED; approval by an authorized role; release regenerates the revision hash through the existing governed process; public input never edits a production catalogue.
- **02F PCC workspace.** Read-mostly console view of the table in section 4 plus the queue, behind its own server-side role check and authorization-matrix row (no new role).
- **02I acceptance.** Real-browser pass in all activated languages (RTL, Day/Night, mobile), extending the Group 5 fixture approach; the notice and workflow screens do not exist yet.

## 6. Owner decisions requested
Confirm or set the community-review threshold; approve the 02H wording; decide the order of 02B to 02F against QUALITY-01 (they share the report panel and its lifecycle); confirm that an AI validation must come from a pass independent of the drafting run.
