# NGMP-01 — Current-state inventory and gap register

Status: implemented (documentation and source audit only). Not CI verified, merged, deployed, activated or accepted.
Baseline: `main` at `1442916d` (after PR 1018). Source: the Owner-approved NGMP source package (`NGMP-MASTER.md`, `INTEGRATION.md`, five reference TypeScript modules). The reference modules are contracts, not production code (their own `INTEGRATION.md` says so); nothing was copied or registered.

## 1. Method and limits
Inspected `apps/api/src` module folders, the route mounts in `apps/api/src/index.ts`, `apps/api/wrangler.toml` flags, the web route tree under `apps/web/src/app`, and the PCC registry `apps/web/src/lib/platform-console.ts`. Verified from source by listing files, line counts and route declarations. NOT verified in this block: runtime behaviour, table contents, the live route inventory in production, and any performance figure (no baseline has been measured; none is claimed).

## 2. Existing capability (reuse before anything new)
| Capability | Existing implementation (verified by file) | Scope today | Verdict |
|---|---|---|---|
| Business segments | RFM segmentation: `customer-intelligence/rfm*.ts`, `db/schema/business-rfm-configs.ts`; web `dashboard/loyalty/segments/page.tsx` | Business only; confirmed purchases; no defaults | Reuse; extend with the NGMP filter allowlist |
| Business communication | `communications/` (campaign, preview, delivery gate, consent, policy, 3 channels) mounted at `/communications`, `/customer-communications`; web `dashboard/loyalty/communications` | Business only; email/sms/whatsapp, audience `all_members` or `rfm_segment`; synthetic provider | Reuse; extend audience and in-app channel |
| Message Centre | `messaging/` (conversations, contact policy) at `/messaging`, `/messaging/me`; web `dashboard/messages`, `loyalty/dashboard/messages` | Business to own members | Reuse; do not add a competing menu |
| Business automation | `automation/` (workflow definition, ingest, runner, sweep, flag) at `/automation`; web `dashboard/loyalty/automation`; `db/schema/automation.ts` | Business only; workflows, runs, steps, cancel | Reuse; add platform scope through the same engine |
| Kiosk | `kiosk-terminal/` (terminal credential, register, revoke, revoke-all) at `/kiosk-terminals`; `kiosk/kiosk-flow.ts` at `/kiosk`; web `app/kiosk`, `dashboard/loyalty/kiosks`; flag `KIOSK_ENABLED` | Business, branch terminals | Reuse; verify replay, session reset, revoke against the NGMP kiosk rules |
| Notifications and inbox | `notifications/` (delivery, templates, operational inbox, job), `community/notifications` | Existing | Reuse as the delivery sink |
| Community and publishing | `network/` (screening, publication, moderation, MEDIA-01 authority), `community/` (feed, posts, consent); flag `NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED` | Existing; official authority owner or delegate only | Preserve; announcements must go through it |
| Queues | `queue/` (platform job validation, dead letter, official media job) | Existing | Reuse for fan-out |
| PCC | Ten departments; `communications` department exists with a read-only overview page `app/platform/communications/page.tsx` | Overview only | Extend inside the existing registry |
| Surveys | SURVEY-01 engine | Merged | Preserve unchanged |

## 3. Gap register (what is genuinely missing)
| ID | Gap | Operation | Needs |
|---|---|---|---|
| G1 | Platform-scope segments (businesses, customers): rule schema, versioned save, count preview, archive | NGMP-02 | Additive migration (needs migration authorization), service, `/platform` routes, PCC participants workspace, cross-scope denial tests |
| G2 | Platform announcement composer, audience (all, businesses, customers, country, segment), delivery status, read analytics | NGMP-03 | Reuse MEDIA-01 publication path; durable outbox + queue fan-out; dedup; withdrawal; PCC communications workspace |
| G3 | In-app channel and own-segment audience for business communication inside the existing Message Centre | NGMP-04 | Extend `communications` audience and the Message Centre; keep consent and enrolment rechecks at send |
| G4 | Platform-scope automation (onboarding, subscription, inactivity, maintenance notices) with dry-run, history, pause | NGMP-05 | Scope-bound rules in the existing engine; trusted events; durable idempotency key; no publishing bypass |
| G5 | Kiosk acceptance: one-time challenge, replay denial, session reset, revoke, cashier-confirmed redemption through the existing ledger | NGMP-06 | Review `kiosk-terminal` and `kiosk-flow` against the rules; add missing tests and controls |
| G6 | Route and bundle boundaries, lightweight shell | NGMP-07 | Baseline first (bundle sizes, waterfalls); no speculative rewrite |
| G7 | Authority integration review across all of the above | NGMP-08 | Effective-grant checks from the database on every request; matrix tests |
| G8 | Measured query, cache and queue optimisation | NGMP-09 | Profile on a representative database; compare before and after |
| G9 | Consolidated acceptance | NGMP-10 | Exact-head CI on GitHub Actions and CircleCI |

## 4. Constraints carried into every block
Preserve MEDIA-01 publishing authority and PCC departments; reuse GLOBAL-UX-02 components; no second identity, feed, Message Centre, survey engine, kiosk or ledger; tenant predicate in every query; shared Zod contracts; actor and tenant from server context only. New capabilities default closed behind their own controls. No shared-database migration, deployment, DNS change, external messaging or paid provisioning without the Owner's explicit instruction.

## 5. Sequence and what is not done
Recommended order: NGMP-02 (platform and business segment foundation, needed as the audience for 03, 04 and 05) then NGMP-03, 04, 05, 06, with 07 and 09 after a measured baseline, 08 as a review gate on each, and 10 last. NGMP-02 to NGMP-10 are NOT STARTED. No performance baseline exists yet; every target in the master specification remains unmeasured.
