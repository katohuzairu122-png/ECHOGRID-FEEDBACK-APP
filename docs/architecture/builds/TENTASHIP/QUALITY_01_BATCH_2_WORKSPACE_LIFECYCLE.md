# QUALITY-01 batch 2: PCC workspace, lifecycle, reporter history

Status: implemented; tested locally; not CI verified; not merged; not deployed; not activated (same control `QUALITY_REPORTS_ENABLED`, off by default; API and web both need it "true").

## Scope
In: PCC "Quality & Feedback" workspace (queue and detail), status lifecycle with append-only history, audited atomic transitions, the reporter's own history with the team's public message, reporter reopen, migration 0180, localization.
Out (not started): notifications to reporters (needs a notification type and 16-locale copy; the history page is the visible record), screenshot, confidential-path wiring, translation-governance integration, anonymous reports, retention job, acceptance (batch 3).

## Authority
- Workspace routes `/api/v1/platform/quality-reports` (summary, queue, detail, transition): generic 404 while off, then authentication, then `requirePlatformRole(['support','admin'])` (role re-read from the database each request). Billing and role-less accounts get 403. The console registry lists the workspace only for support and admin and only while the control is on; the registry never grants access.
- Reporter routes (customer and staff plane) list and reopen only the caller's own reports; another person's report is a generic 404. Impersonated sessions are refused.

## Lifecycle (shared contract `QUALITY_TRANSITIONS`)
SUBMITTED to TRIAGED, DUPLICATE, REJECTED; TRIAGED to UNDER_REVIEW, IN_PROGRESS, DUPLICATE, REJECTED; UNDER_REVIEW to IN_PROGRESS, RESOLVED, DUPLICATE, REJECTED; IN_PROGRESS to UNDER_REVIEW, RESOLVED; RESOLVED to VERIFIED, CLOSED, REOPENED; VERIFIED to CLOSED, REOPENED; CLOSED, DUPLICATE, REJECTED to REOPENED; REOPENED back into triage or review. Rules enforced under a row lock: REJECTED needs an internal reason; DUPLICATE needs an existing original that is not itself a duplicate; VERIFIED needs a different person than the one who recorded RESOLVED; a reopen that would collide with an identical open report from the same reporter is refused (409 `REOPEN_CONFLICT`).

## Privacy and integrity
| Risk | Control |
|---|---|
| Reporter exposed to staff | queue and detail return the role only; no id, name or contact field exists in the response (tested) |
| Internal remarks leaking | `note` is never returned by a reporter route; the reporter sees category, status, dates and the latest `publicMessage` only (tested by exact key set) |
| History edited | trigger forbids event updates (except anonymising an actor) and deletes (except with the parent report); TRUNCATE denied; a second trigger freezes every content column of a report |
| Audit text leak | audit rows (`quality.report_transitioned`) hold from, to, category and a flag; never the text or the reporter |
| Erasure | events disappear with their report on account erasure (tested) |

## Evidence (local)
- API integration quality-lifecycle 11/11 and batch 1 10/10 on a database migrated with the real runner to 0180; runtime-role 16/16; E-2 sweep 1/1 (two routes listed with reasons); API unit 402 files, 5600 tests.
- Web full suite 356 files, 3009 tests; i18n and localization-drafts pass; coverage 70728/70728, 0 missing; tsc and eslint clean in all three packages.
- NOT RUN: real-browser, RTL, Day/Night, mobile and screen-reader acceptance of the workspace and the history page; hosted CI at the time of writing.

## Owner decisions requested
1. Which staff roles may triage (engineering default: support and admin; billing excluded).
2. Reporter reopen window (30 days) and whether reporters should be notified of status changes (and how).
3. Whether admin alone should be allowed to REJECT or CLOSE.
4. Activation order: migration 0180 (and 0179) per environment, then both controls.
