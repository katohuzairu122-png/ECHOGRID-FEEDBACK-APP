# NOTIFY-01F — combined operational acceptance

Status: prepared; **not accepted or authorized for release**.

## Gate order

1. Owner reviews #952 and #953, including their exact-head required checks.
2. Reconcile overlapping localization source/shards, combined catalogue counts and revision-bound release evidence. Do not discard either feature's keys or copy a stale approval hash. Any new combined revision must be reviewed under the existing language-governance rules.
3. Owner merges implementations in the agreed order. Update this acceptance branch against the resulting main. Verify both routes and migration 0183 are present. The dedicated workflow deliberately fails if prerequisites are absent.
4. Run the combined lifecycle workflow on its disposable PostgreSQL 18 service. Record exact candidate SHA and JUnit artifact; require every case to pass. Run the existing complete CI suite and review migration/runtime privilege results.
5. Run browser acceptance against an isolated test environment, including the Platform Console and business Notifications/Inbox surfaces in desktop/mobile, Day/Night and RTL. Verify count refresh, read/unread, mute/unmute, navigation, message confirmation, gift confirmation and actual localized labels. Test a second independent session and denied roles. Record screenshots and outcomes without real customer data.
6. Separately obtain authorization for shared-environment migration/runtime grants, deployment and controlled live test account. Do not submit fake business documents to production; use explicitly authorized test business and permitted evidence. Do not approve the verification request as part of this test.

## Evidence matrix

| Journey | Combined mounted API test | Remaining live/browser evidence |
|---|---|---|
| Business creation and duplicate retry | Authenticated POST, one admin event | Registration UI and email flow |
| Verification submission | Real submission route with synthetic ready evidence metadata on disposable database; review queue, personal read receipts | Private object upload, real permitted evidence and live alert |
| Customer QR enrollment | Real customer join and duplicate retry; tenant denial | QR scanner and customer registration UI |
| Welcome conversation | Real create/replay, explicit message and customer receipt; foreign customer denied | Notifications-to-Messages navigation |
| Welcome gift | Staff/cashier/foreign-owner denial, explicit confirmation, concurrent replay, one ledger adjustment and customer inbox receipt | Gift form, error/confirmation state |
| Inbox lifecycle | Independent admin receipts, owner session renewal, mute/unmute, left-member access revoked | Browser reload, device switch, responsive and localization review |

The harness uses synthetic user/customer fixtures and signed test-only tokens, not email OTP or an external provider. The verification document metadata is only a fixture; it is not a test of storage upload. No background provider delivery is claimed. The test is opt-in with NOTIFY_01F_ACCEPTANCE=1 and requires the named disposable loopback database. No production secrets, account changes or deployment are part of the workflow.

The implementation PRs currently remain open. The acceptance PR is a draft and must not be used as an alternative way of merging unaccepted implementation changes.
