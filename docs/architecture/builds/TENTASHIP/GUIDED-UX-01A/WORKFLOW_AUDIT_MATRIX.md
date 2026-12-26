# GUIDED-UX-01A — Workflow audit matrix (11 workflows)

Evidence classes: **V** read in source, **I** inferred, **U** not verified (verify at the start of the dependent block). Paths are relative to `apps/web/src` unless they start with `apps/`. "Server draft" means a draft state exists in the API schema. Complexity: S small, M medium, L large.

Common facts (V): every flow uses a Next.js server action through `useActionState`; the API validates again and enforces `requirePermission`; the engine in UX-01C must call those same actions. Account login (`app/login`, `app/loyalty/login`) is excluded and stays a direct screen.

## Summary

| # | Workflow | Today | Step structure | Server draft | Resume | Preview | Complexity |
|---|---|---|---|---|---|---|---|
| 1 | Customer registration | 2-screen email flow | request -> verify | none (must stay none for secrets) | none | n/a | M |
| 2 | Business registration | account form + one-field business form | signup -> create business | none | none | none | M |
| 3 | Survey creation | 7-step wizard | format, identity, questions, audience, distribution, preview, publication | yes (`draft` status) but saved only on last step | none | yes (preview step) | M (reference) |
| 4 | Feedback creation | single builder | one form | none verified (publishes versions) | none | none | M |
| 5 | Loyalty programme setup | starter templates + settings + reward dialog | separate screens | yes (programmes default `draft`) | partial | `POST /loyalty/programmes/preview` exists | L |
| 6 | Campaign creation | survey-campaign publish form; promotions panel; comms composer | single forms | comms and survey campaigns have `draft` | none | comms: yes; others U | L |
| 7 | Business profile setup | one editor, draft + publish | one form | yes (BDPN draft route) | partial (draft reload) | yes (`profile/public/preview`) | M |
| 8 | Community post creation | composer, draft + submit | one composer | yes (stage `draft`) | yes (drafts list) | yes (inline preview) | S |
| 9 | Product / service | none in this repository | n/a | n/a | n/a | n/a | out of scope |
| 10 | Staff invitation | two single forms | one form | none | n/a | none | S |
| 11 | Notification campaign | comms composer | one form | yes (`draft`) | partial | yes | M |

## 1. Customer registration
- Routes and components: `app/loyalty/signup/page.tsx`, `signup-request-form.tsx` (124 lines, "Step 1 of sign-up", always answers "check your email" so it never reveals who is registered, V), `app/loyalty/signup/verify/signup-verify-form.tsx` (92 lines). Actions: `lib/actions/customer-email-auth.ts`.
- Steps: request email -> verify -> (profile and consents elsewhere, U). Permissions: public, no session.
- Validation: server side; consent text from `legal.acceptance`. Draft: none, and none may hold the OTP or password.
- Resume: none; a half-finished sign-up restarts. Preview: not applicable (no publication).
- API/DB: customer email-auth endpoints, `customers` and consent tables (U exact). Localization: `auth.login`, `legal.acceptance`, `loyalty.customer.emailAuth` (V). Tests: `app/loyalty/signup` has 0 unit tests (V count); acceptance in `e2e`/`ux-acceptance` U.
- Conversion: keep the anti-enumeration answer; present request, verify and profile as steps in one dialog; reminder only through an expiring non-sensitive resume token (see drafts design). Risks: enumeration leak, OTP in storage, consent capture order. Complexity M.

## 2. Business registration
- Routes: `app/signup/page.tsx`, `signup-form.tsx` (130 lines: full name, email, password, accept terms; a business-verification step is implied by the `auth.businessVerification` namespace and a hidden-email state, I), `app/dashboard/create-business-form.tsx` (44 lines, business name), `app/dashboard/page.tsx` keeps onboarding at `/dashboard` for users with no business (V). Actions: `lib/actions/auth.ts`, `lib/actions/business.ts`. Legal gate: `lib/legal/business-agreement-api` (V import).
- Permissions: public sign-up, then authenticated owner. Validation: server. Draft: none. Resume: none. Preview: none.
- Localization: `auth.signup`, `auth.businessVerification`, `dashboard.createBusiness` (V). Tests: `app/signup` 2 unit tests (V).
- Conversion: split into steps (business basics, category, location, configuration, preview, submit per the package catalogue) only for fields the API already accepts; the package lists category and location which are U here. Never persist the password. Risks: duplicate-business creation, agreement gating, onboarding bypass. Complexity M.

## 3. Survey creation (reference)
- Routes: `app/dashboard/surveys/new/page.tsx`, `survey-builder-wizard.tsx` (247 lines), `format-gallery.tsx`, `format-editor.tsx` (178), `app/dashboard/surveys/templates/page.tsx`, `lib/survey-builder.ts`, `lib/survey-templates.ts`, `components/surveys/survey-preview`. Action `lib/actions/business-surveys.ts` `saveSurveyAction`.
- Steps (V): `format, identity, questions, audience, distribution, preview, publication`; legacy surveys skip `format`. Step-level issues come from `validateDraft` (shared, API re-validates).
- Permissions: `canManage` prop; API permission U exact. Draft: client-held until the last step, where `intent=draft` saves and `intent=publish` publishes; `beforeunload` warning when content exists (V).
- Resume: none for an unsaved wizard; saved surveys reopen with `initial` (V). Preview: yes. Template copy: `applyTemplate` copies a template into the draft (V).
- Localization: `dashboard.surveys`, `dashboard.surveys.templates`, `loyalty.surveyFormats` (V). Tests: 4 unit files under `app/dashboard/surveys`, `w4-acceptance/surveys.spec.ts` (V names).
- Conversion: lift into the engine (UX-01C) as the first adopter; add early server save; keep the seven survey formats engine (`packages/shared-types/src/survey-formats.ts`). Risks: regressions in the seven formats, template localization. Complexity M.

## 4. Feedback creation
- Routes: `app/dashboard/feedback/forms/page.tsx`, `form-builder.tsx` (214 lines). Action `lib/actions/feedback-forms.ts` (`publish` handler, `publishVersion`/`publish` labels, V).
- Steps: single form with an editable question list. Draft: none server side (V: `DraftQuestion` is client state; a rejected publish keeps typed input, HFR-12B). Resume: none. Preview: none seen (U).
- Constraints: existing anonymous-feedback and privacy rules must hold. Localization: `feedback.formBuilder`, `common` (V). Tests: 5 unit files under `app/dashboard/feedback` (V).
- Conversion: needs a server draft or versioned-draft concept before Resume is honest (may need schema work, U). Risks: publishing changes the live QR form. Complexity M.

## 5. Loyalty programme setup
- Routes: `app/dashboard/loyalty/page.tsx` (programme overview call `/loyalty/programmes`), `app/dashboard/loyalty/programme/page.tsx` (redemption schedule), `settings/settings-form.tsx` (97), `rewards/reward-form-dialog.tsx` (425), `card/page.tsx`, `components/loyalty-programmes/template-starter.tsx`. API: `apps/api/src/loyalty/loyalty.routes.ts` (`GET/POST /programmes`, `POST /programmes/preview`, `rewards:manage`), `card-design/card-design.routes.ts` (`from-starter`).
- Draft: programmes are created `draft` and only one can be `active` (V, `loyalty-programs.ts`); setup state `pending|configured` (`loyalty_program_setup`, V). Preview endpoint exists (V).
- Resume: partial (drafts are listed; U how). Localization: `loyalty.staff.*`, `loyalty.programmes.templates`.
- Conversion: starter loyalty as disabled draft (package rule) matches the existing `draft` default; the cost-acceptance gate and activation are separate explicit steps. U: whether `template-starter` creates a disabled draft today. Risks: merchant-funded liability, points economics are not universal defaults, tiers. Complexity L.

## 6. Campaign creation
Three distinct surfaces share the word campaign; the audit treats them separately.
- Survey campaigns: `app/dashboard/surveys/campaigns/publish-form.tsx` (133 lines, `publishCampaignAction` in `lib/actions/tcsa`), schema statuses `draft, active, paused, closed`. Templates and audience from `lib/tcsa-types`.
- Product promotions: `components/tcsa/product-promotions-panel.tsx` (U depth).
- Communications: see workflow 11.
- Permission, preview and Resume for the first two: U. Conversion: only after the commercial entitlement rules (TCSA) are re-read; no pricing or allowance may be invented. Complexity L.

## 7. Business profile setup
- Routes: `app/dashboard/profile/public/page.tsx`, `public-profile-form.tsx` (301), `preview/page.tsx`, `status-actions.tsx`. Action `lib/actions/business-public-profile.ts`; BDPN draft route (V comment).
- Draft yes, publish gated by existing approval. Preview page yes. Localization `dashboard.publicProfile`. Tests: 1 unit file.
- Conversion: split the 301-line form into steps (details, media, location/contact, privacy, preview); keep the BDPN routes. Complexity M.

## 8. Community post creation
- Routes: `app/dashboard/community/posts/page.tsx`, `posts-manager.tsx` (361), `eligibility-panel.tsx`, `community-rules-checklist.tsx`. Action `lib/actions/business-posts.ts`. Publication rules: unified publishing (MEDIA-01), `CommunityPublicationService`, separate direct-publication flag.
- Already has draft, submit, preview, a sent dialog and an after-submit state machine (V). 7 unit files plus W4 browser coverage for the customer side.
- Conversion: lowest risk; a good second adopter. Must not change publication authority or screening. Complexity S.

## 9. Product / service creation
No consumer product or service creation workflow was found in this repository (V: route listing). The only catalogue surface is the partner catalogue `app/dashboard/network/catalogue` (B2B). This belongs to the partner-commerce architecture and Tentaship Digital Commerce is not to be modified. Status: out of scope for this repository; record as a cross-product dependency.

## 10. Staff invitation
- Routes: `app/dashboard/settings/team/invite-form.tsx` (77), `team-members.tsx`, `team-access-form.tsx`; cashiers: `app/dashboard/branches/cashiers/invitations/invitations-view.tsx`. Actions `lib/actions/team.ts` (`inviteTeamMemberAction`, resend, cancel, revoke, update).
- One form with a role select; permissions per role are server enforced. Draft: none and not needed. Preview: needs a "what this role can do" summary before send (the package's explicit send gate). Localization `auth.teamAccess`. Tests: 1 unit file, `ux-acceptance/team-roles.spec.ts`.
- Conversion: three short steps (identity, role, review) then explicit send. Risks: role escalation display must come from the API, never from the client. Complexity S.

## 11. Notification campaign creation
- Routes: `app/dashboard/loyalty/communications/page.tsx`, `components/communications/campaign-composer.tsx`, `campaign-controls.tsx`, `policy-form.tsx`. API schema `communications.ts` (`communication_policies`, `communication_campaigns`, `communication_deliveries`, `communication_suppressions`), statuses `draft, scheduled, sending, completed, cancelled`.
- Composer: channel, audience (all members or one segment), message; Preview and Estimate store nothing and send nothing; Save stores a draft (V header). Sending is a separate control (U).
- Gate: external sends require consent and policy (`CommunicationsPolicy`, suppressions). Localization `loyalty.communicationsCentre`. Tests: `components/communications` has 0 unit files.
- Conversion: steps (content, audience, channel and consent, timing, preview) then explicit send; add the missing tests first. Complexity M.

## Cross-cutting gaps
1. No shared step engine; no shared leave-guard.
2. Registration and feedback forms have no server draft.
3. Three workflows have no unit tests at their form layer (customer sign-up, communications composer; business registration has two).
4. Preview and explicit confirmation exist in surveys, posts, profile and communications; they are absent for feedback, staff invitation and registration.
