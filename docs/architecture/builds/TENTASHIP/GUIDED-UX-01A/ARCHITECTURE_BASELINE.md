# GUIDED-UX-01A — Architecture baseline

Status: AUDIT. Nothing here is implemented. No migration, flag, deployment or merge is part of this block.

## 1. Purpose, scope and method

Purpose: record what the repository already provides for the Owner-approved Guided UX package (TENTASHIP-GUIDED-UX-01: one guided pop-up step at a time, durable drafts, Resume / Snooze / Dismiss reminders, preview and explicit confirmation before any publication) so UX-01B to UX-01H extend the existing architecture instead of rebuilding it.

Method: static reading of the source at `main` `2bdb1f49` (PR 1061 merge) with targeted searches. No browser run, no API run, no database inspected. Evidence classes used throughout this folder:

- **V** = verified by reading the cited file.
- **I** = inferred from the cited file, not confirmed end to end.
- **U** = not verified; must be checked at the start of the block that depends on it.

Limits: the audit did not execute any flow, did not read every API validator, did not count translation keys per workflow. Capability words follow the Owner's strict vocabulary: implemented, partial, missing.

Package precedence (package CLAUDE.md, V): written requirements beat the illustrations. The illustrated desktop sidebar on the Dashboard is not authorization to replace the Dashboard gateway.

## 2. Capability inventory

| Capability | State | Evidence |
|---|---|---|
| Accessible dialog primitive | implemented | `apps/web/src/components/ui/dialog.tsx` (Base UI Dialog, pre-1.0 beta, wrapped so only this file imports it), `dialog.test.tsx` |
| Confirm dialog, detail drawer | implemented | `apps/web/src/components/ds/confirm-dialog.tsx`, `ds/detail-drawer.tsx`, `ds/shared-components.test.tsx` |
| Reusable bottom sheet | missing | The mobile Menu sheet lives inside `components/workspace/workspace-navigation.tsx` (uses a `<details>` element, V) and is not a reusable component |
| Shared multi-step engine | missing | Only bespoke flows exist (section 4) |
| Back button | implemented | `components/workspace/back-button.tsx` (`workspaceParentPath`, safe parent fallback), `back-button.test.tsx` |
| Route-derived title | implemented | `components/workspace/context-title.tsx` (`titleForPath`, longest-prefix match on the permission-filtered registry) |
| Workspace shell with compact header | implemented | `components/workspace/workspace-shell.tsx` (Back, home logo, context, theme toggle unless `themeInMenu`) |
| Role-specific bottom navigation + Menu | implemented | `app/dashboard/dashboard-nav.tsx`, `dashboard-mobile-nav.tsx`, `components/workspace/workspace-navigation.tsx` |
| Feature section tabs | implemented | `components/workspace/category-tabs.tsx`, `workspace-tabs.tsx`, `app/dashboard/surveys/sections-nav.tsx` |
| Business gateway and role landing | implemented | `app/dashboard/page.tsx` (onboarding stays here, cashier redirected by `managementGate`), `lib/workspace-access.ts`, `lib/permissions.ts` |
| Server-held draft state in features | partial (per feature) | section 3 |
| Cross-feature draft store / "Unfinished tasks" list | missing | no shared table or route found (V: schema listing, `app/dashboard` routes) |
| Reminder scheduling for drafts | missing | see `DRAFTS_AND_REMINDERS_DESIGN.md` |
| Cross-device local autosave | missing | no `localStorage` / `sessionStorage` draft use in the audited form files (V grep) |
| Leave-page protection | partial | survey wizard asks the browser to confirm (`beforeunload`, V); other forms do not |
| In-app inbox that derives items without storing personal data | implemented | `components/workspace/operational-inbox-page.tsx`, `apps/api/src/notifications/operational-inbox.service.ts`, `operational-inbox.routes.ts` |
| Notification delivery (email, SMS) | implemented | `apps/api/src/notifications/notification-delivery.service.ts`, `notification-job.ts`; push has no delivery implementation (comment in `notification-job.ts`, V) |
| Per-category customer consent | implemented | migration 0208 `customer_notification_categories`; `apps/api/src/notifications/customer-notification-categories.service.ts`, `notification-category-policy.ts` |
| Owner-only UI progress state precedent | implemented | `apps/api/src/db/schema/guidance-progress.ts` (tutorial ids, step numbers, flags; no personal data) |
| Scheduled jobs | implemented | `apps/api/wrangler.toml` cron triggers (daily, weekly, monthly, others) |
| Translation governance | implemented | `docs/architecture/builds/TENTASHIP/I18N_D01_LOCALE_PUBLICATION_RUNBOOK.md`; any edit to `apps/web/messages/en/*.json` changes the draft-locale revision pins |
| Design-system contract | implemented | `GLOBAL_UX_02_DESIGN_SYSTEM.md` (section 6.3 contextual navigation, permanent) |

## 3. Existing draft states by feature (server side)

| Feature | Draft state | Evidence |
|---|---|---|
| Surveys | `surveys.status` and `survey_versions.status` include `draft` | `apps/api/src/db/schema/surveys.ts` (`SURVEY_STATUSES`, `SURVEY_VERSION_STATUSES`, V) |
| Survey campaigns | `draft, active, paused, closed` | `surveys.ts` `SURVEY_CAMPAIGN_STATUSES` (V) |
| Loyalty programmes | default `draft`; one `active` per business enforced | `apps/api/src/db/schema/loyalty-programs.ts` (V) |
| Loyalty card designs | `draft, published, archived` | `loyalty-card-designs.ts` (V) |
| Communications campaigns | `draft, scheduled, sending, completed, cancelled` | `apps/api/src/db/schema/communications.ts` (V) |
| Business community posts | stages `draft, awaiting_review, live, rejected, suspended, archived` | `app/dashboard/community/posts/posts-manager.tsx` (V) |
| Public business profile | draft route (BDPN) with publish action | `app/dashboard/profile/public/public-profile-form.tsx` header comment (V) |
| Feedback forms | no server draft verified; the builder publishes versions directly and `Draft` in the code is client state only | `app/dashboard/feedback/forms/form-builder.tsx` (V) |
| Registrations | none (and must not hold secrets) | `app/signup/signup-form.tsx`, `app/loyalty/signup/signup-request-form.tsx` (V) |
| Staff invitations | none (single form; invitation is itself the record) | `app/dashboard/settings/team/invite-form.tsx` (V) |

Meaning: five features already have a server-side draft concept that a guided flow can use through the existing authenticated write path. Registration and invitation have no draft concept and need a different treatment (see `DRAFTS_AND_REMINDERS_DESIGN.md`).

## 4. Existing wizard and dialog implementations

| Component | Shape | Notes |
|---|---|---|
| `app/dashboard/surveys/new/survey-builder-wizard.tsx` (247 lines) | 7 steps with a format step (`format, identity, questions, audience, distribution, preview, publication`), 6 for legacy surveys | The reference implementation. Shared validator `lib/survey-builder.ts` `validateDraft` (API validates again). Nothing is saved before the last step; last step offers `intent=draft` and `intent=publish` (V). Uses `useActionState(saveSurveyAction)`. Has a preview step (`components/surveys/survey-preview`). |
| `app/dashboard/loyalty/rewards/reward-form-dialog.tsx` (425 lines) | Single dialog, one long form | `step` matches are HTML number-input attributes, not wizard steps (V). Candidate for splitting into steps. |
| `app/dashboard/branches/branch-form-dialog.tsx` (219 lines) | Single dialog form | Not a multi-step flow (V). |
| `app/dashboard/community/posts/posts-manager.tsx` (361 lines) | Composer with Save draft and Submit, inline preview, sent dialog | Pre-existing draft lifecycle, preview block and `Dialog` confirmation (V). |
| `components/communications/campaign-composer.tsx` | Preview and Estimate (nothing stored or sent), Save stores a draft | V (file header). |
| `components/loyalty-programmes/template-starter.tsx` | Starter programme templates | Uses `loyalty.programmes.templates`; how it creates the programme (disabled draft or not) is U. |
| `components/guidance/guided-tour.tsx`, `activation-dialog.tsx` | Tutorials and activation prompts | Existing guidance system; not a data-entry engine. |

## 5. Permissions

- Business write routes are guarded server side with `requirePermission(...)` plus `requireBusinessWideAccess` (e.g. `apps/api/src/loyalty/loyalty.routes.ts` programmes: `rewards:manage` to create or preview, `loyalty:view` to read; V).
- Web pages use `managementGate` (`lib/workspace-guard.tsx`), `getMyAccess` (`lib/permissions.ts`) and `RestrictedPanel` (`components/workspace/restricted-panel.tsx`). The guided engine must reuse these and never decide authorization on the client.
- Role map for landing: no business -> onboarding at `/dashboard`; cashier -> Serve Customers; owner and manager -> Overview.

## 6. Notification infrastructure and what it can and cannot carry

- `notifications` table (`apps/api/src/db/schema/notifications.ts`): `business_id` NOT NULL, `recipient_address` NOT NULL, channel email or SMS. It therefore cannot carry a reminder for a person who has no business yet or no address stored, and it is a delivery log, not an in-app reminder surface (V).
- Operational inbox: derives items on read, stores no new copy of personal information (service header, V). This is the closest existing home for in-app reminders.
- Customer category consent (0208) governs customer-facing categories; business-side reminders use `business-notification-settings.ts` (U for exact fields).

## 7. Localization and accessibility baseline

- Namespaces in use by the audited flows are listed in `WORKFLOW_AUDIT_MATRIX.md` (V from `useTranslations` calls).
- New English strings are a governed change (draft-locale revision pins, `I18N_D01`). Each block that adds strings needs the governed locale release path, which is an Owner-visible cost.
- Dialog accessibility depends on Base UI Dialog (focus trap, Escape) plus `useOperationalBusy` and `useWorkspaceTheme` hooks in `dialog.tsx` (V). RTL, 320 px and 200% text acceptance exists for Owner screens in `ux-acceptance/owner-international.spec.ts` (design system section 6.4).

## 8. Tests that already protect these surfaces

Unit and component test files counted per area (V, `find ... -name '*.test.ts*'`): `app/signup` 2, `app/loyalty/signup` 0, `app/dashboard/surveys` 4, `app/dashboard/feedback` 5, `app/dashboard/loyalty` 17, `app/dashboard/community` 7, `app/dashboard/profile` 1, `app/dashboard/settings/team` 1, `app/dashboard/branches` 10, `components/communications` 0, `components/surveys` 1.

Browser specs present under `apps/web/` (V, listing): `w4-acceptance/` (community, customer-post-moderation, acceptance), `ux-acceptance/` (platform-roles, owner-international and others), `e2e/` (`e2e/loyalty.spec.ts`, `e2e/feedback-inbox.spec.ts`; `w4-acceptance/surveys.spec.ts`; `ux-acceptance/cashier-role.spec.ts`, `ux-acceptance/team-roles.spec.ts`). Which of these cover each guided workflow end to end is U and is listed per workflow in the matrix.

Known CI fact relevant to the programme: the W4 browser workflow is path-filtered (it did not run on PRs 1058 and 1059 and a stale spec went unnoticed until audited). Any block touching Community, feedback, loyalty or sign-up UI must either match the filter or run the affected browser spec locally and record the evidence.

## 9. Database baseline

- Migration journal: 209 entries (newest 0208 `customer_notification_categories`, applied on staging and production). `apps/api/drizzle/`.
- Tables relevant to this programme are listed in section 3 and section 6. No table exists for cross-feature drafts or reminders (V).
- Migration governance: `docs/MIGRATION-GOVERNANCE.md` applies; UX-01D alone may need a migration and needs a separate Owner approval request.

## 10. Cross-product boundary

This repository is the Tentaship loyalty and community platform (formerly Echo Grid). Tentaship Digital Commerce (TCDC), Project Zero, ACG and JARVIS are separate. The audit found no consumer product-or-service creation workflow in this repository; the closest surface is the B2B network catalogue (`app/dashboard/network/catalogue`, `app/dashboard/network/page.tsx`) which belongs to the partner-commerce architecture. No file of any other product was read or changed.

## 11. Findings that shape the plan

1. The reusable foundation (dialog, confirm dialog, drawer, back, title, shell, inbox, delivery, cron) is strong; the missing pieces are a step engine, a cross-feature draft/reminder model and a sheet component.
2. The survey wizard is the right reference but holds all state in the browser until the last step; it needs engine-level autosave before it can honor Resume.
3. Registration cannot persist secrets, and the existing `notifications` table cannot address a person without a business; both constrain UX-01D and UX-01G.
4. The header rule (GLOBAL-UX-02-OD-03) and the "feature-local hamburger" need one reconciled contract (see `NAVIGATION_CONTRACT.md`).
5. W4 path-filter gap is a process risk for every UI block.
