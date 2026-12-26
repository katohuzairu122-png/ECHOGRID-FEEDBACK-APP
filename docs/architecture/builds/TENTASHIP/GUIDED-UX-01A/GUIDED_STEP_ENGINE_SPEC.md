# GUIDED-UX-01A — Shared guided-step engine specification (for UX-01C)

Status: SPECIFICATION ONLY. Reference implementation: `apps/web/src/app/dashboard/surveys/new/survey-builder-wizard.tsx`. Presentation primitives: `components/ui/dialog.tsx` (Base UI) and `components/ds/*`. No code is written in UX-01A.

## 1. Goals and non-goals
- One reusable component that shows exactly one step at a time in a dialog (desktop) or sheet (mobile) and hands completion to the feature's existing server action.
- Non-goals: replacing server validation, deciding authorization on the client, owning feature business rules, changing account login.

## 2. Step registry and sequencing
A feature declares a typed definition:
- `id` (stable string, also the draft key), `version` (integer, bumped when steps change so old drafts migrate or are discarded).
- `steps[]`: `{ id, titleKey, descriptionKey?, component, validate(draft) -> Issue[], skipIf?(draft), serverSave?(draft) }`.
- `finalGate`: `{ previewComponent, confirmLabelKey, consequenceKey, onConfirm(draft) -> server action }`.
- `permission`: the permission string the page already uses; the engine receives an `allowed` boolean computed on the server and renders `RestrictedPanel` when false. The engine never reads roles itself.
Sequencing is linear with optional `skipIf` (the survey wizard already skips `format` for legacy surveys). Branching is out of scope for UX-01C.

## 3. Validation
- Step-level: the feature's validator (survey wizard: `lib/survey-builder.ts` `validateDraft`, issues carry a `step`). Next is enabled only when the current step has no issues.
- The server action validates again and is authoritative; the engine surfaces its error codes through the feature's `errors.*` translation keys.
- Errors never clear typed input.

## 4. Navigation between steps
Next, step Back, direct jump to an earlier completed step from the progress list, Close. Jumping forward past an invalid step is disabled. Back restores earlier edits from the in-memory draft.

## 5. Draft save and recovery contracts
Two storage levels, always labelled differently in the UI:
1. In memory (unsaved). Lost on refresh; a leave guard warns (`beforeunload` as in the survey wizard).
2. Server saved (durable). Saved through the feature's authenticated write path; the engine calls `serverSave(draft)` at configured steps and shows "Saved as draft" only after the response. Idempotency key: `principal + business + workflow id + draftId`, sent as a header or field the server dedupes. Revision counter prevents stale overwrites (`409` -> reload prompt).
Recovery: the engine loads the draft by id, checks `version`, and opens the last valid step. A draft that fails validation on resume opens at the first failing step. Details and storage model: `DRAFTS_AND_REMINDERS_DESIGN.md`.
Never stored: passwords, OTPs, payment credentials, verification proof (engine field filter: fields flagged `secret: true` are excluded from every save path and from reminders).

## 6. Permission boundaries
Server computes `allowed`; every save and confirm re-authorizes on the API (`requirePermission`, `requireBusinessWideAccess`). Draft ids are scoped to principal and business; the API refuses another principal's draft unless the feature's own shared-edit policy allows it. Impersonation banners and read-only roles render the engine read-only or not at all.

## 7. Progress tracking
`stepIndex`, `completedStepIds`, `lastValidStepId` held in the engine; persisted with the draft. Progress list is `<ol>` with `aria-current="step"`.

## 8. Error and retry behavior
Per-step inline errors (`role="alert"` as in `wz-error`); network failure keeps the draft in memory and offers Retry; a partial server save keeps the id and says so (the wizard already shows `partialSaved`); duplicate submit is blocked by `pending` and by the idempotency key.

## 9. Preview and confirmation gates
The final step renders the feature's real preview (survey preview, post preview, profile preview page, campaign preview), a plain statement of the consequence and, for merchant-funded rewards or discounts, the cost summary and an acknowledgement checkbox (merchant cost acceptance, no invented figures). The confirm button is distinct from Save and continue and is the only control that calls the publish, activate or send action. Account for the feature flags: if a control is off, the gate shows the unavailable state instead of a dead button.

## 10. Accessibility
Base UI dialog gives focus trap and Escape; add: title association, step heading focus on change, live region announcing "Step N of M", visible focus, 44 px targets, no focus loss on validation, screen-reader labelled progress, reduced-motion respect, works with 200% text and RTL.

## 11. Responsive layout
Sheet below 640 px (full height, sticky action bar above the on-screen keyboard), dialog above. One content column; no horizontal scrolling at 320 px; long labels wrap.

## 12. Translation integration
Titles, descriptions, button labels and errors come from translation keys supplied by the feature; the engine ships its own small `guidedFlow.*` namespace (Next, Back, Save and continue, Saved as draft, Discard, Keep editing, Step N of M). Any new English strings go through the governed locale release (`I18N_D01`).

## 13. Extension points
`steps[].component` (feature UI), `validate`, `serverSave`, `skipIf`, `previewComponent`, `onConfirm`, `templates` (Use recommended / Customize / Start blank, copied into the draft), `analyticsEvent` hooks (no personal data). The engine exposes nothing that touches the network itself.

## 14. Adoption order and proof
1. Extract from the survey wizard without changing behavior; keep its existing tests green.
2. Add engine unit tests (sequencing, validation gating, leave guard, a11y roles) and one browser spec.
3. Convert the second adopter (business community post) to prove reuse.
4. Only then convert further workflows (UX-01E to UX-01G).

## 15. Out of scope
Server storage (UX-01D), reminders, navigation changes (UX-01B), registration secrets handling beyond the exclusion rule.
