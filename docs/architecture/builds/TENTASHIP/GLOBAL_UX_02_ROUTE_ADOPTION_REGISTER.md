# GLOBAL-UX-02 route adoption register

Every `page.tsx` under `apps/web/src/app` (212 routes), classified. "Adopted" means the shared design system applies through the shared shell (compact toolbar, density tokens, responsive navigation, compact legal footer); it does not claim that every page body was rewritten. No route is blocked. Generated from the repository at the time of the change; re-generate when routes are added.

Summary: Intentionally exempted: 47, Adopted: 165

| Route | Classification | Basis |
|---|---|---|
| `/` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/account/choose` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/account/recovery` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/account/recovery/cancel` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/account/recovery/email` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/appeal-access` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/b/[handle]` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/businesses` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/cashier` | Intentionally exempted | Transaction-first cashier/kiosk shell with camera and permissions-policy constraints; no authenticated browser fixture in this batch to prove a change safe |
| `/cashier/account` | Intentionally exempted | Transaction-first cashier/kiosk shell with camera and permissions-policy constraints; no authenticated browser fixture in this batch to prove a change safe |
| `/cashier/login` | Intentionally exempted | Transaction-first cashier/kiosk shell with camera and permissions-policy constraints; no authenticated browser fixture in this batch to prove a change safe |
| `/cashier/redeem` | Intentionally exempted | Transaction-first cashier/kiosk shell with camera and permissions-policy constraints; no authenticated browser fixture in this batch to prove a change safe |
| `/cookies` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/dashboard` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/analytics` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/analytics/search` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/billing` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/billing/partner-terms` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/branches` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/branches/[branchId]` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/branches/cashiers` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/branches/cashiers/activity` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/branches/cashiers/invitations` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/cashier` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/cashier/accounts` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/cashier/activity` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/cashier/invitations` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/community` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/community/insights` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/community/notices` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/community/participation` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/community/posts` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/discovery` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/feedback` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/feedback/forms` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/accounts/[accountId]` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/accounts/[accountId]/rewards` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/analytics` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/automation` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/card` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/cashiers` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/communications` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/customers` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/integrations` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/kiosks` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/programme` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/purchases` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/purchases/[id]` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/redeem` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/rewards` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/rewards/[id]` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/scan` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/segments` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/settings` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/loyalty/tiers` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/messages` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/messages/[conversationId]` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/network` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/network/[partnershipId]` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/network/business/[handle]` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/network/catalogue` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/network/catalogue/discover` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/network/inquiries` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/network/inquiries/[id]` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/notifications` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/notifications/inbox` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/overview` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/profile` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/profile/public` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/profile/public/preview` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/profile/verification` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/publishing` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/reports` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/settings` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/settings/closure` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/settings/team` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/settlements` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/support` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/support/[id]` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/surveys` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/surveys/analytics` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/surveys/distribution` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/surveys/my` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/surveys/new` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/surveys/responses` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/dashboard/surveys/templates` | Adopted — shell level | Compact toolbar and density scope via WorkspaceShell; page bodies keep their existing components (row-level migration is follow-up) |
| `/feedback/[token]` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/forgot-password` | Intentionally exempted | Authentication and recovery flows keep their dedicated layout; tokens apply, no structural change (security-sensitive) |
| `/governance-complaints` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/governance-complaints/[id]` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/governance-complaints/updates` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/independent-governance` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/independent-governance/[id]/evidence` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/independent-governance/incidents` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/invite/[token]` | Intentionally exempted | Authentication and recovery flows keep their dedicated layout; tokens apply, no structural change (security-sensitive) |
| `/kiosk` | Intentionally exempted | Transaction-first cashier/kiosk shell with camera and permissions-policy constraints; no authenticated browser fixture in this batch to prove a change safe |
| `/legal` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/legal/[slug]` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/legal/[slug]/history` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/legal/[slug]/versions/[id]` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/login` | Intentionally exempted | Authentication and recovery flows keep their dedicated layout; tokens apply, no structural change (security-sensitive) |
| `/loyalty/[token]` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/loyalty/accept-terms` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/loyalty/dashboard` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/[businessId]` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/[businessId]/messages` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/[businessId]/notifications` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/appeals` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/community` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/community/feed` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/community/feed/comments/[handle]` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/community/people` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/community/people/compose` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/community/people/connections` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/community/people/journeys` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/community/people/mine` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/community/people/notifications` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/discover` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/loyalties` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/messages` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/notifications` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/phone` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/profile` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/profile/account` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/profile/help` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/profile/language` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/profile/manage` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/profile/notifications` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/profile/privacy` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/profile/security` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/qr` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/reports` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/settings` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/settings/email/verify` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/settlements` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/settlements/[settlementId]` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/support` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/support/[id]` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/support/complaints` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/support/complaints/[id]` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/support/complaints/updates` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/surveys` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/dashboard/surveys/[campaignId]` | Adopted — shell level | Customer shell uses compact toolbar and density scope; pages stay customer-friendly, not dashboards |
| `/loyalty/deletion/pending` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/loyalty/floating-card/ready` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/loyalty/invite/[token]` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/loyalty/join` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/loyalty/login` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/loyalty/login/email` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/loyalty/signup` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/loyalty/signup/verify` | Intentionally exempted | Public, marketing or customer join flow with its own layout; tokens apply, no structural change in this batch |
| `/platform` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/access` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/audit-log` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/billing` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/billing/plans` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/business-network` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/business-network/[reportId]` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/business-network/catalogue` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/business-network/enrollments` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/business-network/participations` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/business-network/partnerships/[partnershipId]` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/business-network/terms` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/business-verifications` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/business-verifications/[businessId]` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/businesses` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/businesses/[id]` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/commercial` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/communications` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/configuration` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/customers` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/customers/[id]` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/customers/appeals` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/customers/appeals/[appealId]` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/customers/reports` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/customers/reports/[reportId]` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/departments/[department]` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/enforcement` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/legal` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/legal/[slug]` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/legal/localization` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/legal/localization/compare` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/legal/versions/[id]` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/loyalty` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/network-moderation` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/network-moderation/access` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/network-moderation/appeals` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/network-moderation/drafts` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/network-moderation/history` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/network-moderation/publishing` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/network-moderation/reports` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/notifications` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/operations` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/publishing` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/quality` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/quality/[id]` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/staff` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/support` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/support/appeals` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/tentaship` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/translation` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/platform/translation/[id]` | Adopted (shell, tokens, shared tabs; dashboard and business/customer workspaces fully) | Compact toolbar, ResponsiveNav category row, density scope |
| `/privacy` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/refunds` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/reset-password` | Intentionally exempted | Authentication and recovery flows keep their dedicated layout; tokens apply, no structural change (security-sensitive) |
| `/signup` | Intentionally exempted | Authentication and recovery flows keep their dedicated layout; tokens apply, no structural change (security-sensitive) |
| `/staff-invitation` | Intentionally exempted | Authentication and recovery flows keep their dedicated layout; tokens apply, no structural change (security-sensitive) |
| `/support` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/support/account-access` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/terms` | Intentionally exempted | Legal and governance documents keep their reviewed, accessible reading layout and AppFooter links (legal accessibility) |
| `/verify-email` | Intentionally exempted | Authentication and recovery flows keep their dedicated layout; tokens apply, no structural change (security-sensitive) |

## OD-03 verification addendum (authenticated evidence, local Chromium)
Status words are strict: a route is "verified" only where an authenticated browser run measured it.

| Surface | Identity | Evidence | Status |
| --- | --- | --- | --- |
| `/dashboard/{overview,loyalty,branches,community,feedback,settings}` | Owner | `ux-acceptance/owner-baseline.spec.ts` (360/390/1280, light and dark) | Verified locally; hosted CI pending |
| `/dashboard/{overview,loyalty,branches,community,settings}` and `/dashboard/settings/team` | Manager, Staff | `ux-acceptance/team-roles.spec.ts` (invitation flow; navigation is a subset of the owner's; staff lands on the scan workspace) | Verified locally; hosted CI pending |
| `/dashboard/settings/team` members and pending invitations | Owner | Shared DataTable, DetailDrawer, ConfirmDialog and CompactList adopted; drawer and dialog fit at 390 and 1280 px; pending list measured at 320, 390 and 1280 px | Implemented, verified locally |
| `/dashboard/overview` branch filter | Owner | Shared SearchableSelect adopted (type to filter, hidden `branch` field in the existing GET form; server still validates the id; Apply button raised to 44 px). Browser-verified at 360 and 1280 px (`ux-acceptance/branch-select.spec.ts`: no overflow, no overlap, no target under 43 px); 3 unit tests. No new i18n keys. Status: implemented, tested locally; CI pending. |
| `/platform`, `/platform/{businesses,customers,staff}` | Administrator, support, billing, no platform role | `ux-acceptance/platform-roles.spec.ts` | Verified locally; hosted CI pending |
| `/loyalty/dashboard/{community,messages,notifications,profile,qr,loyalties,surveys,settlements}` | Customer | `e2e/customer-shell-acceptance.spec.ts` (ten widths, light/dark, Arabic RTL, 200% text, no business or platform destination in navigation) | Verified locally; hosted CI pending |
| `/cashier`, `/cashier/redeem`, `/cashier/account` | Cashier | `ux-acceptance/cashier-role.spec.ts`: owner creates a managed cashier through the real cashier-account API (password re-authentication included), the cashier signs in with business code, username and password; six widths, light and dark; header holds no language or theme control; Account tab does | Verified locally; hosted CI pending |
| `/loyalty/deletion/pending` and the closed dashboard | Restricted customer (deletion pending) | `e2e/customer-shell-acceptance.spec.ts`: six widths, light and dark, no dashboard link, `/loyalty/dashboard*` redirects to the pending page | Verified locally; hosted CI pending |
| Firefox and WebKit (local, real stack, 2026-12-19) | Owner, platform admin/support/billing/no-role, manager/staff, cashier, owner RTL/de/es/fr/200% text, overview branch filter | Playwright 1.61 Firefox and WebKit installed into a scratch path; the same `ux-acceptance` specs run with `UX_ASSERT=1`; owner routes at ten widths (320, 360, 375, 390, 412, 768, 820, 1024, 1280, 1920), light and dark | PASS on both engines after two findings: (1) WebKit-only: the cashier camera viewfinder derived about 358 px of inline size from `min-block-size` x `aspect-ratio` and overflowed 320-375 px screens on `/cashier` and `/cashier/redeem` (fixed: a definite `inline-size: 100%`); (2) navigation aborted by client redirects (Firefox `NS_BINDING_ABORTED`, WebKit "interrupted") made specs fail, now retried by `safeGoto` (specs only, no product change). Customer-shell acceptance (customer-auth fixture) and the PCC spec on these engines are not re-run here (PCC already runs Firefox/WebKit in CI). Hosted CI still runs the ux acceptance specs on Chromium only. |

Observed, not changed: the root layout's inline theme-initialisation script logs React's development warning "Encountered a script tag while rendering React component" on client navigation (cashier run); it is the documented pre-existing pattern and is not a hydration mismatch. A transient API rate limit shows the dashboard's "We couldn't confirm your access" state, which is the intended fail-closed behaviour.
