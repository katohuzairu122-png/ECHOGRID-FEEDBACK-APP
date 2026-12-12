# BRANCH-PRO-01 — Professional Branch Management and Operational Workspace

Owner-supplied brief and implementation approval: 2026-12-12. Baseline main: 2a3fbe24.

## First independent slice

- Business-wide branch directory uses the existing guarded branch list, with explicit paging bound, real record counts, batched per-card management/creator summaries, search, country/status filters, deterministic sort and missing location attention conditions. Administrative status is never displayed as live activity.
- The detail URL is a guarded, tenant-checked view backed by GET /branches/:id. Existing business and branch authorizations remain the sole authority; unknown/unauthorized IDs do not render metadata. Create and mutation controls require the corresponding existing permissions.
- Current Team grants supply direct branch assignments; a Manager role with an exact branch grant is displayed, but business-wide grants and the business owner are not presumed to be managers. Creator is the existing recorded actor resolved through the authorized Team directory, or shown as unavailable/not recorded. Cashier figures count active, unlocked managed accounts assigned to the exact branch. Team and cashier administration reuse existing guarded workflows and do not add permissions.
- Performance is a read of the existing authorized, feature- and entitlement-controlled branch analytics route, not a client-side split of business totals. Verified purchase and purchasing-customer counts use the branch's reporting time zone and explicit 1-, 7- or 30-day periods. A missing, denied or non-branch response is unavailable, not zero.
- QR actions keep the existing lazy allocation, print, downloads, regeneration confirmation and server permissions. These branch enrollment and feedback codes are not the universal customer QR. Existing soft-delete confirmation and session termination are preserved, with deletion placed in Settings.
- The create dialog retains the existing server-generated reference, previews actual form data, and directs managers to the new workspace. The existing branch API remains authoritative for creator, idempotency, validation and write permissions.

## Existing capability follow-through

- Branch-scoped managers discover only their existing authorized action contexts. Each visibility, branch detail, analytics, QR and mutation request passes the exact selected branch to the existing tenant middleware; it does not create a grant. Business-wide creation and existing business-wide Team/cashier controls are not expanded.
- Settings exposes the existing authorized active/inactive PATCH only, with a consequence notice and confirmation. Existing enrollment/invitation flows and active location lists use this status. This does not introduce a new automatic cashier-session, accrual or redemption rule; archive reactivation is not exposed.
- Existing latitude/longitude are editable and directions are shown only with a valid recorded pair. QR/setup history does not declare that a branch is online.
- Recent counter history uses the existing branch-authorized cashier activity route and excludes any row not attributed to the exact tenant and branch. A separate bounded administration projection reuses the existing business-wide `audit:view` gate and shows only timestamp and event label for branch creation/changes and explicitly branch-attributed QR regeneration. Raw audit data is not returned.

## Not included in this slice

No fabricated historical creator, dates, team, readiness, enrollment, transaction or financial data; no added operational states or automatic activation controls; no branch-specific loyalty engine. Real branch images, descriptions, custom reference input, operating hours, fuller management assignment details, complete administrative history, branch-attributed reward/point/enrollment trends and Community publishing association need further reconciliation. MEDIA-01-UNIFIED is separate; publication authority, audience and screening are not changed here. No migration or release is authorized by this PR. Before rollout, exercise signed-in owner and branch-scoped staff on an isolated fixture, including authenticated QR and write operations.
