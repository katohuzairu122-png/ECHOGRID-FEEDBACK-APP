# GUIDED-UX-01A — Implementation roadmap

Dependency order: A (this audit) -> B and C (independent, either first) -> D (needs C) -> E (needs C, D optional) -> F (needs C, D) -> G (needs C, D, legal review) -> H. Each block is one authorized increment: implement, debug, verify, report, stop. Every UI block runs the browser acceptance for the surfaces it touches and records which CI workflow covered them (W4 is path-filtered; see baseline section 8).

## UX-01B — Navigation
- Source: `components/workspace/workspace-shell.tsx`, `workspace-navigation.tsx`, `context-title.tsx`, `app/dashboard/dashboard-nav.tsx`, `dashboard-mobile-nav.tsx`, section nav files; new feature-menu icon per `NAVIGATION_CONTRACT.md`.
- Acceptance: Back and feature menu on every non-root feature page, no unauthorized destination, cashier unchanged, 320 to 1920 px, light and dark, RTL, existing `workspace-navigation.test.tsx` and `layout-guards.test.tsx` green.
- Risks: header clutter against OD-03; duplicated lists. Dependencies: Owner D1 to D4. Owner gates: decision register approval; merge by Owner.

## UX-01C — Shared guided-step engine
- Source: new `components/guided-flow/*` (engine, sheet/dialog wrapper, progress, leave guard), `guidedFlow.*` translations; extract from `survey-builder-wizard.tsx`.
- Acceptance: behavior-identical survey wizard (existing tests green), engine unit tests, one browser spec, a11y checks (focus, Escape, live region), second adopter (business community post) proves reuse.
- Risks: regression in the seven survey formats; focus handling on mobile keyboards; Base UI beta API. Dependencies: none. Owner gates: translation governed release for new strings; merge by Owner.

## UX-01D — Drafts and reminders
- Source (phase 1, no migration): read-only "Unfinished tasks" list from existing draft states; leave guard everywhere.
- Source (phase 2, after approval): migration for the index table, API routes, in-app reminders in the operational inbox, flags `GUIDED_*` closed by default.
- Acceptance: close mid-step, refresh, network drop, two tabs, snooze, dismiss, completion, permission revocation, ownership change, expiry, keyboard only; reminders carry no draft text; no secrets stored (test asserts the filter).
- Risks: reminder spam, privacy, stale pointers, migration governance. Owner gates: migration approval (staging first, then production), flag activation, any external reminder channel, scheduler activation.

## UX-01E — Surveys and feedback
- Source: survey flow on the engine with early save; feedback builder gets a server draft or versioned draft (schema impact U), default templates copied as drafts (`lib/survey-templates.ts`), default feedback form.
- Acceptance: question-by-question editor, editable choice arrays, accurate preview, pre-publication checks, anonymous feedback privacy unchanged, existing survey and feedback tests green.
- Risks: feedback publish replaces the live QR form; template localization. Gates: explicit publish approval in UI; migration only if feedback drafts need schema (separate approval).

## UX-01F — Loyalty and publishing
- Source: programme creation and starter on the engine, using `POST /loyalty/programmes` and `/programmes/preview`; business posts, profile and communications campaigns converted.
- Acceptance: starter programme stays a disabled draft until explicit activation; merchant cost acceptance step; no invented pricing or allowances; send gates for communications; Community publication authority and flags unchanged; posting never grants points.
- Risks: merchant-funded liability, tiers and LP rules, consent for sends. Gates: Owner approval of cost-acceptance wording; no external send without consent policy.

## UX-01G — Registration and remaining setup
- Source: customer sign-up and business registration steps (anti-enumeration and consent preserved), staff invitation steps, other setup if modules exist.
- Acceptance: login untouched, no secret persisted, verification and approval gates intact, onboarding not bypassable.
- Risks: enumeration, consent order, duplicate business. Gates: legal review of consent text order (existing `legal.acceptance`); Owner D6.

## UX-01H — Integrated acceptance and sign-off
- Source: browser acceptance across roles and multi-business, mobile and desktop, translation audit, security tests, draft and reminder lifecycle, preview fidelity, full hosted CI.
- Acceptance: classification IMPLEMENTED only on evidence; Owner separately authorizes migration, deployment, flag activation and merge.

## Cross-block rules
No block starts without explicit Owner authorization. TCDC, Project Zero, ACG and JARVIS are never modified. Production and staging changes, migrations and flag activation each need their own instruction.
