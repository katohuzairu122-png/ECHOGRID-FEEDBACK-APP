# GUIDED-UX-01A — Acceptance criteria

Applies to UX-01B to UX-01H. A criterion is met only with recorded evidence (command output, test name, screenshot reference). Strict status words: implemented, tested, CI verified, merged, deployed, activated, accepted.

## A. Engine and flow behavior
- A1 One step is visible at a time; Next is enabled only after step validation.
- A2 Back restores earlier edits; Close with unsaved edits asks Save draft, Discard or Keep editing.
- A3 "Saved as draft" appears only after the server confirms; unsaved state is labelled differently.
- A4 The final confirm control is separate from Save and continue and names the consequence.
- A5 Server validation and authorization are never bypassed (a test calls the API without permission and is refused).
- A6 A refused submit keeps all typed input.

## B. Draft and reminder lifecycle (UX-01D)
- B1 Resume after refresh, tab close, network drop and a second tab; revision conflict handled.
- B2 No password, OTP, payment credential or verification proof is ever stored (a unit test inspects every save payload and reminder).
- B3 Reminders: first about 24 h after last edit, then at most every 72 h; Resume, Snooze, Dismiss work; stop on completion, dismissal, expiry, revocation.
- B4 Reminders contain no draft text or personal data; wording for finished drafts is "Review and publish".
- B5 Isolation: another user or business cannot read or resume a draft (API test).
- B6 Disabled notifications and closed flags produce no reminder.

## C. Preview and confirmation
- C1 Every publish, activation, outgoing message and merchant-funded liability shows a complete preview and needs an explicit confirm.
- C2 Starter loyalty programme is created disabled and cannot become active without the explicit activation step and cost acceptance.
- C3 Templates are copied into editable drafts; editing never mutates the shared template.

## D. Navigation and roles
- D1 Dashboard remains the gateway; cashier still lands on Serve Customers; owner and manager land on Overview.
- D2 Feature pages have the icon-only Back and the feature menu from the permission-filtered registry; no unauthorized destination.
- D3 Account login and recovery are unchanged.
- D4 Role isolation: business and customer contexts, multi-business switching, platform roles unaffected.

## E. Responsive and accessible
- E1 320 to 1920 px, light and dark, RTL, 200% text, long labels: no overflow or overlap.
- E2 Focus trap, Escape, focus return, step heading focus, live-region progress, 44 px targets, keyboard-only completion of every workflow.
- E3 Reduced motion respected.

## F. Localization
- F1 No raw translation keys in any step (the existing soft-navigation spec pattern, `w4-acceptance/soft-navigation-messages.spec.ts`).
- F2 New English strings follow the governed locale release path; draft locales stay unreviewed until the Owner approves.

## G. Security and governance
- G1 Audit events for create, resume, complete, expire, dismiss, external send, without content.
- G2 Feature flags default closed; no change to Community, badge, shuffle or drop controls.
- G3 No migration applied, no deployment, no merge by Claude; migrations and deployments need the Owner's explicit instruction.
- G4 No test is disabled, skipped or weakened to obtain green.

## H. Verification set per block
Typecheck and lint for touched packages; unit tests; browser acceptance for affected flows with the exact command and the CI workflow that covers it (or a local run if path filters skip it); hosted CI green on the latest head; separate classification for implemented, verified and production activation.

## I. Audit-block (UX-01A) self-check
The eight documents exist, cross-reference real paths, state evidence class, and contain no implementation (see the PR's verification notes).
