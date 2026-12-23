# Tentaship — Network Governance, Communication and Modular Performance Architecture (NGMP)

Status: OWNER APPROVED — DESIGN BASELINE; implementation and validation pending.
Owner approval: 2026-12-23, consolidated conversation approval.
Scope: Tentaship Loyalty (ECHOGRID-FEEDBACK-APP), with integration boundaries for other Tentaship modules. Preserve existing development and release gates.

## 1. Dual-level architecture
Retain business Segments, Communication, Automation and Kiosk. Add independent platform Segments, Communication and Automation to the platform console. No platform-facing customer kiosk. Platform may oversee device registration, security and health. Share underlying identity, authorization, event and delivery infrastructure rather than duplicate engines. Preserve owner/manager/cashier separation; cashiers serve customers, not administer campaigns or rules. Delegated management permissions must be explicit.

## 2. Communication
Platform administrators with explicit permission can publish official announcements to the entire community (businesses and customers), businesses only, customers only, selected countries or authorized platform segments. Support preview, scheduling, delivery analytics, maintenance, feature, policy, security and community notices. Community-wide announcements appear in the Community feed and notification centre and eligible in-app inboxes for both audiences; distinguish official sender, deduplicate users with multiple roles, track read state. Preserve single Community entry and Points & Membership / Feed structure. Business communication belongs in the existing Message Centre, not a competing interface. Businesses can target only their enrolled loyalty members, individually or by own segments; private messages stay private, eligible announcements appear in personalized feeds. Enforce audience eligibility at delivery, consent, opt-out, rate limits, audit and channel configuration. No unauthorized cross-tenant access or unsolicited external-channel activation.

## 3. Segments
Platform console has separate Businesses and Customers categories. Business categories: active, inactive, new, industry, country/region, plan, feature adoption. Customer categories: active, inactive, new, multi-business membership, country/region, network participation and engagement. Business-level segments use own membership, visits, tiers, points, redemptions and retention. Support dynamic membership rules, previews and counts. Platform analytics must be purpose-limited; businesses cannot inspect other businesses' customer activity. Apply tenant and role checks server-side.

## 4. Automation
Separate platform and business rule configurations with a shared execution engine: trigger, condition, action, outcome. Platform examples: business welcome/onboarding, subscription reminders, participant re-engagement, feature/maintenance notices, network participation. Business examples: member welcome, birthday offers, points expiry, inactivity, reward availability, tier updates, retention. Validate authority and audience at execution; consent, budgets, idempotency, retries, scheduling, rate limits, audit, failure visibility and outcome tracking. No business rule can acquire platform privileges. No unauthorized financial or points mutations.

## 5. Kiosk
Business-only configurable mode on existing tablet, phone, computer or touchscreen, assigned to branch and registered device. Combine identification, personalized self-service and cashier-assisted transactions. Customer can scan membership QR or scan kiosk QR on own phone, securely identify or join, view own business membership, points, rewards, activity, give feedback/surveys and request redemption. Membership number alone is not authentication for private information. Avoid public-device passwords; use short-lived scoped sessions, secure pairing, automatic clearing on completion/inactivity. Cashier verifies purchase; loyalty engine calculates authorized points; scanning alone cannot issue points. Redemption requires authoritative approval and atomic verification. No admin access or cross-customer leakage. Ordering and payments are future authorized Commerce integrations, not part of initial kiosk scope.

## 6. Modular routing and performance
Prioritize independent route loading and optimization of existing application before physically splitting deployments. Proposed entry points (not existing or authorized DNS changes): tentaship.com (shell), loyalty.tentaship.com, survey.tentaship.com, connect.tentaship.com, automation.tentaship.com, community.tentaship.com, commerce.tentaship.com, kiosk.tentaship.com, admin.tentaship.com. Shared account and consistent navigation; secure cross-origin authentication if separate origins are justified. No repeated login, no token leakage. Subdomains alone do not improve speed. Audit existing Next.js/OpenNext Worker, API and database paths first; select route boundaries based on measurements. Load only requested module; lightweight shell, route-level splitting, lazy loading, selective prefetch, edge caching of safe assets, indexed queries, bounded API payloads, connection reuse, background campaigns and automation, pagination, image optimization and safe optimistic UI. Never cache private data across tenants or falsely confirm points, redemption or financial operations before server confirmation.

## 7. Performance acceptance
Proposed approved engineering targets: INP <=200 ms and LCP <=2.5 s at p75; cached internal navigation <=300 ms; typical read API <=500 ms (define percentile and test profile during audit). Establish baseline, measure cold/warm navigation, mobile devices, representative countries and constrained networks; record before/after results and regressions. Immediate visible interaction feedback, no unnecessary blocking initialization. Targets are not current measurements or guarantees. Performance acceptance applies to every operation.

## 8. Development sequence
- NGMP-01: existing architecture and performance audit.
- NGMP-02: platform business/customer segments.
- NGMP-03: platform communication and community announcements.
- NGMP-04: business communication / Message Centre consolidation.
- NGMP-05: platform/business automation separation.
- NGMP-06: business kiosk operational redesign.
- NGMP-07: independent module routing/loading.
- NGMP-08: shared identity and cross-module authorization.
- NGMP-09: database, API, caching and frontend optimization.
- NGMP-10: security, performance and end-to-end acceptance.

Audit current implementations before changing them; reuse existing components and reconcile prior architecture decisions. Test negative permissions, cross-tenant isolation, announcement delivery to both audiences, duplicate suppression, kiosk session reset, automation retry/idempotency, and performance regression. Preserve existing CI federation and use CircleCI fallback where applicable. Record evidence, blockers and actual implementation status. This document records design approval only; no migration, production deployment, DNS change, paid provisioning, external messaging activation or production release is authorized by this record. No changes to unrelated repositories.
