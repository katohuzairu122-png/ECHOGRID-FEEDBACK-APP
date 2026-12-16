# QUALITY-01 batch 3: translation context, confidential path, browser acceptance

Status: implemented; tested locally; not CI verified; not merged; not deployed; not activated (same control `QUALITY_REPORTS_ENABLED`, off by default). No migration, no shared database.

## Delivered
- **I18N-GOV-02D (feedback, partial).** The panel offers an optional "text identifier" only for the wording categories (SPELLING_ERROR, WRONG_TRANSLATION, UNCLEAR_WORDING). It is accepted only in dotted-identifier shape (so free text cannot pass through it), is meant for staff and reviewers who were given an identifier, and is shown to the reporter before sending. Reports carry no other new field.
- **Version context.** The server action (never the form) adds the catalogue revision from the language registry for the 12 drafted languages (none exists for en, es, fr, ar) and the app version from the deployment variable `APP_VERSION` when it is set and well formed. Anything malformed is omitted, never rejected, so a report is not lost over its context. The panel states that these are sent. Pure helper: `apps/web/src/lib/quality-report-context.ts`.
- **PCC detail** shows the language version (first 19 characters) and the app version beside the existing text identifier. Support and admin only, as before.
- **Confidential path (security).** Verified end to end in a real browser: choosing SECURITY_VULNERABILITY removes the description and submit controls and offers only the link to `/support`; the API still refuses the category (422 `USE_CONFIDENTIAL_PATH`) and a database check backs it.
- **Localization.** 5 keys (3 `common.reportIssue.*`, 2 `platform.console.quality.*`) in 16 locales (batch files `b8t`, `b8u`). The 12 drafted locales remain unreviewed machine drafts; no human review is claimed. Registry revision hashes recomputed.
- **Browser acceptance.** `e2e/components/quality-panel.spec.ts` drives the real panel in Chromium (desktop and Pixel 7) in all 16 languages (LTR and RTL): non-modal open and focus, submitted fields exactly as listed, confidential redirect, Escape returns focus, no overflow, no leaked keys; axe WCAG 2.2 AA in Day and Night for en, fr, ar, ur, zh-Hans. Automated only: no human screen-reader pass.

## Not delivered, with reason
| Item | Why |
|---|---|
| I18N-GOV-02E workflow, 02F translation workspace | Need a migration and an authorized role for approval; the existing lifecycle already queues WRONG_TRANSLATION reports. Separate block. |
| Screenshot upload | Needs the media pipeline's screening and retention rules applied to a new upload class; Owner decision. |
| Anonymous public reports | Needs abuse controls beyond the current account-bound daily cap; Owner decision. |
| Cashier PWA panel | Excluded to protect transactions; Owner decision. |
| Retention job | The runtime role has no DELETE on the report tables by design; purge needs a migrator-governed job; Owner decision on 730 days and on the mechanism. |
| Reporter notifications | Needs a notification type and 16-locale copy; Owner decision. |
| Click-to-pick text capture | The identifier is typed for now; automatic capture of the text under the pointer is a later design. |
| Human screen-reader pass, Night contrast on WebKit | Not run here. |

## Decisions still with the Owner
Category list (eight of ten proposed), 730-day retention, daily cap of 20, 30-day reopen window, billing in triage, reporter notifications, anonymous reports, cashier panel, retention mechanism, setting `APP_VERSION` in the deployment.
