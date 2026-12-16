# I18N-GOV-02B, 02C, 02E, 02F, 02I: validation intake, translation notice, correction workflow, workspace, acceptance

Status: implemented; tested locally; not CI verified; not merged; not deployed; not activated. Migration 0181 is applied only to a local disposable database; no shared database was touched. Two new controls, both off by default and absent from every committed Worker config: `TRANSLATION_NOTICE_ENABLED` (02C) and `TRANSLATION_GOVERNANCE_ENABLED` (02E/02F), each needed in the API and the web environment.

## What exists now
| Block | Delivered | Honest limits |
|---|---|---|
| 02B | `aiValidationSubmissionProblems` / `toAiValidationRecord` (shared-types) accept a validation only if it is independent of the drafting run (different run, different model or tool), covers all seven areas, names the CURRENT revision, has zero open findings and carries the not-a-native-speaker flag. `scripts/i18n-validation-packet.mjs <locale> <outDir>` builds the validator's input (exact revision, all source/translation pairs, blank submission template). | **No validation was performed and no record was produced.** The committed evidence lists stay empty and all 12 languages stay AI_TRANSLATED. The drafting model cannot certify its own output, and an independent pass was not run. |
| 02C | Table `translation_notice_acknowledgements` (append-only, apart from every consent), customer and staff acknowledgement routes, a non-modal notice for the 12 drafted languages only, never on transaction or sign-in screens, always offering another language, remembered per language and notice version (browser storage) and recorded server-side for a signed-in person. | **The notice wording is a draft** (`draft-1`) pending the Owner's approval; legal has not approved it and it states no legal term. Anonymous visitors are not recorded (nothing identifies them). |
| 02E | Tables `translation_corrections` and `translation_correction_events` (content frozen by trigger, history append-only, no delete, no truncate). REPORTED, VALIDATION, REVIEW, APPROVED, CORRECTED, RELEASED (or REJECTED with a reason). Approval and release are the platform administrator's; the proposer can never approve; a release needs the reference of the governed change AND the language's registry revision must have changed since the proposal (the hash was regenerated through the existing process). | The workflow never writes a catalogue: public input and staff proposals change nothing in production text. |
| 02F | Read-only readiness table (class, basis, recorded revision, open corrections, open text reports; evidence counts 0 and 0) and the correction queue, detail and forms. Support and admin; no new role. | A language is shown as machine-drafted and unreviewed because that is what the records say. |
| 02I | Real-Chromium acceptance in all 16 languages, desktop and Pixel 7, LTR and RTL; axe WCAG 2.2 AA in Day and Night for en, fr, ar, ur, zh-Hans, de. Two accessibility defects found and fixed: a 20-pixel link target in the shared language selector, and an unfocusable scroll region. | Automated evidence only. No human screen-reader pass; the 12 languages stay unreviewed machine drafts. |

## Security
- Both controls are fail-closed (exact "true"; a generic 404 before authentication). Role is re-read from the database on every request; billing and role-less accounts get 403. Impersonated sessions cannot acknowledge the notice.
- Audit entries record the language and key and the status change, never the proposed text. No reporter is identified anywhere in the workspace.
- Runtime role: the three tables are classified (INSERT/SELECT, with column-level UPDATE only on corrections); the customer-data inventory lists the acknowledgements; the E-2 sweep lists the staff acknowledgement route.

## Owner decisions still open
Approve the notice wording (and decide whether legal must see it); decide whether to run the independent validation (which model or tool, which drafted languages first) and the community-review threshold (engineering default 2); whether notice acknowledgements need a retention period; activation of the two controls per environment; applying migration 0181 per environment.

## Owner decisions recorded
- Notice wording `draft-1`: approved by the Owner as product copy. No legal approval is claimed; activation of `TRANSLATION_NOTICE_ENABLED` still needs the Owner's explicit instruction naming the environment.
- QUALITY-01 defaults confirmed (10 categories, 730 days, 20/day, 30-day reopen, support and admin triage); reporter notifications: none.
- Independent validation: the Owner's reply did not name a path. No validation was performed and no record was created; a Claude-family self-review does not satisfy 02B.
- Independent validation: the Owner chose to DEFER it. No validation has run; all 12 drafted languages stay AI_TRANSLATED.
