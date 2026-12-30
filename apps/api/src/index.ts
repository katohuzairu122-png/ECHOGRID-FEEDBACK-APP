import { cashierScopeGuard } from './middleware/cashier-scope';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { requestId } from 'hono/request-id';
import type { Bindings, PlatformJob } from './config/env';
import { isPlatformJob } from './queue/platform-job-validation';
import { handleDeadLetterBatch } from './queue/dead-letter-consumer';
import { describeQueueFailure } from './queue/queue-failure-metadata';
import { errorHandler } from './lib/error-handler';
import { requestTrace, TRACE_HEADER } from './lib/request-trace';
import { customerSupportRoutes, businessSupportRoutes, platformSupportRoutes } from './support/support.routes';
import { customerComplaintRoutes, staffComplaintRoutes, independentGovernanceRoutes } from './support/confidential.routes';
import { parseAllowedOrigins } from './lib/allowed-origins';
import { globalApiRateLimit } from './middleware/rate-limit';
import { auditTrail } from './middleware/audit';
import { authRoutes } from './auth/auth.routes';
import { cashierSessionRoutes } from './cashier-sessions/cashier-sessions.routes';
import { cashierAccountRoutes } from './cashier-accounts/cashier-accounts.routes';
import { customerInvitationRoutes } from './customer-invitations/customer-invitations.routes';
import { businessClosureRoutes } from './business-closure/business-closure.routes';
import { platformBusinessClosureRoutes } from './platform/business-closure.routes';
import { platformTentashipBadgeRoutes } from './platform/tentaship-badge.routes';
import { platformShuffleRoutes } from './platform/shuffle.routes';
import { platformDropsRoutes } from './platform/drops.routes';
import { platformShuffleDropRoutes } from './platform/shuffle-drop-link.routes';
import { platformGovernanceRoutes } from './platform/governance.routes';
import { customerTentashipBadgeRoutes, businessTentashipBadgeRoutes } from './tentaship-badges/badge-routes';
import { cashierActivityRoutes } from './cashier-activity/cashier-activity.routes';
import { businessRoutes } from './businesses/business.routes';
import { b2bRoutes } from './b2b/b2b.routes';
import { businessCategoryRoutes } from './businesses/business-category.routes';
import { teamRoutes } from './team/team.routes';
import { branchRoutes } from './branches/branch.routes';
import { visitSessionRoutes } from './visits/visit-session.routes';
import { qrRoutes } from './qr/qr.routes';
import { publicBusinessDirectoryRoutes } from './public/business-directory.routes';
import { feedbackRoutes } from './feedback/feedback.routes';
import { feedbackFormRoutes } from './feedback/feedback-form.routes';
import { customerAuthRoutes } from './customer-auth/customer-auth.routes';
import { customerRecoveryRoutes } from './customer-auth/customer-recovery.composition';
import { customerEmailAuthComposition } from './customer-auth/customer-email-auth.composition';
import { customerEmailLinkComposition } from './customer-auth/customer-email-link.composition';
import { customerSessionLifecycleComposition } from './customer-auth/customer-session-lifecycle.composition';
import { customerDeletionComposition } from './customer-account/customer-deletion.composition';
import { customerMembershipRoutes } from './customer-relationships/customer-membership.routes';
import { customerLanguageRoutes } from './customer-language/customer-language.routes';
import { customerGuidanceProgressRoutes, staffGuidanceProgressRoutes } from './guidance/guidance-progress.routes';
import { customerSanctionAppealRoutes } from './platform/customer-appeal.routes';
import { customerAppealAccessRoutes } from './platform/customer-appeal-access.routes';
import { customerDiscoveryRoutes, businessDiscoveryRoutes } from './shuffle-discovery/discovery.routes';
import { customerQualityReportRoutes, publicQualityReportRoutes, staffQualityReportRoutes, platformQualityReportRoutes } from './quality/quality-report.routes';
import { customerTranslationNoticeRoutes, staffTranslationNoticeRoutes, platformTranslationGovernanceRoutes } from './translation/translation-governance.routes';
import { customerProfileRoutes } from './customer-profile/customer-profile.routes';
import { businessAppearanceRoutes } from './business-appearance/business-appearance.routes';
import { customerIdentityLinkRoutes, staffIdentityLinkRoutes } from './identity-links/identity-link.routes';
import { privacyCenterRoutes } from './privacy/privacy-center.routes';
import { consentRoutes } from './consent/consent.routes';
import { loyaltyRoutes } from './loyalty/loyalty.routes';
import { requestDbScope } from './middleware/request-db';
import { staffMfaRoutes } from './staff-mfa/staff-mfa.routes';
import { platformStaffMfaRecoveryRoutes } from './platform/staff-mfa-recovery.routes';
import { cardDesignRoutes } from './loyalty/card-design/card-design.routes';
import { cashbackRoutes, coalitionRoutes, familySettingsRoutes, membershipRoutes, referralRoutes } from './loyalty/families/families.routes';
import { crmDirectoryRoutes } from './customer-relationships/crm-directory.routes';
import { rfmRoutes } from './customer-intelligence/rfm.routes';
import { promotionRoutes } from './loyalty/promotions/promotion.routes';
import { automationRoutes } from './automation/automation.routes';
import { businessAssetRoutes } from './assets/business-asset.routes';
import { integrationRoutes } from './integrations-centre/integration.routes';
import { sweepAutomation } from './automation/automation-sweep';
import { loyaltyAnalyticsRoutes } from './analytics-aggregate/loyalty-analytics.routes';
import { communicationRoutes, customerCommunicationRoutes } from './communications/communication.routes';
import { kioskRoutes, kioskTerminalRoutes } from './kiosk-terminal/kiosk.routes';
import { sweepTcsaExpiry } from './campaigns/tcsa/tcsa-expiry';
import { tcsaRoutes, tcsaCustomerRoutes, tcsaReviewRoutes } from './campaigns/tcsa/tcsa.routes';
import { loyaltyCustomerRoutes } from './loyalty/loyalty-customer.routes';
import { analyticsRoutes } from './analytics/analytics.routes';
import { notificationsRoutes } from './notifications/notifications.routes';
import { guidedRoutes } from './guided/unfinished-tasks.routes';
import { platformOperationalInboxRoutes, businessOperationalInboxRoutes } from './notifications/operational-inbox.routes';
import { platformBusinessRoutes } from './platform/business-directory.routes';
import { platformB2bRoutes } from './platform/b2b.routes';
import { platformCustomerRoutes } from './platform/customer-directory.routes';
import { platformAnnouncementRoutes, businessAnnouncementRoutes } from './platform/announcements/announcement.routes';
import { platformSegmentRoutes } from './platform/segments/segment.routes';
import { platformStaffAccessRoutes } from './platform/staff-access.routes';
import { platformConfigGovernanceRoutes } from './platform/config-governance.routes';
import { platformCommandCentreRoutes } from './platform/command-centre.routes';
import { platformDepartmentOverviewRoutes } from './platform/department-overviews.routes';
import { platformAuditLogRoutes } from './platform/audit-log.routes';
import { platformBillingPlansRoutes } from './platform/billing-plans.routes';
import { platformBillingSubscriptionsRoutes } from './platform/billing-subscriptions.routes';
import { platformCommunityPointRulesRoutes } from './platform/community-point-rules.routes';
import { platformCommunityPointLedgerRoutes } from './platform/community-point-ledger.routes';
import { platformCommunityPointAdjustmentRoutes } from './platform/community-point-adjustments.routes';
import { platformCommunityPilotRoutes } from './platform/community-pilot.routes';
import { platformOpsRoutes } from './platform/ops.routes';
import { platformMessagingPolicyRoutes } from './platform/messaging-policy.routes';
import { platformBusinessProfileModerationRoutes } from './platform/business-profile-moderation.routes';
import { businessProfileRoutes } from './business-profile/business-profile.routes';
import { businessVerificationRoutes, platformBusinessVerificationRoutes } from './business-verification/business-verification.routes';
import { sweepExpiredVerifications } from './business-verification/business-verification.service';
import { internalStripeReadAdminRoutes } from './internal/stripe-read-admin.routes';
import { platformOrphanSettlementRoutes } from './platform/orphan-settlement.routes';
import { billingRoutes } from './billing/billing.routes';
import { partnerConsentRoutes } from './partner-credits/partner-consent.routes';
import { partnerContinuityRoutes } from './partner-continuity/partner-continuity.routes';
import { partnerCapabilityRoutes, platformPartnerCapabilityRoutes } from './partner-continuity/capability-enrollment.routes';
import { stripeWebhookRoutes } from './billing/stripe-webhook.routes';
import { messagingRoutes } from './messaging/messaging.routes';
import { messagingCustomerRoutes } from './messaging/messaging-customer.routes';
import { fraudSignalRoutes } from './fraud/fraud-signal.routes';
import { surveyRoutes } from './surveys/survey.routes';
import { surveyCustomerRoutes } from './surveys/survey-customer.routes';
import { communityCustomerRoutes } from './community/community-customer.routes';
import { communityBusinessRoutes } from './community/community-business.routes';
import { communityFeedRoutes } from './community/community-feed.routes';
import { platformNetworkModerationRoutes } from './platform/network-moderation.routes';
import { platformLegalDocumentRoutes } from './platform/legal-documents.routes';
import { publicLegalDocumentRoutes } from './public/legal-documents.routes';
import { networkBusinessPostRoutes } from './network/network-business-post.routes';
import { OfficialMediaJobService } from './network/official-media-jobs';
import { officialMediaFeedRoutes } from './network/official-media-feed.routes';
import { networkPostImageRoutes } from './network/network-post-image.routes';
import { networkFollowRoutes } from './network/network-follow.routes';
import { networkEngagementRoutes } from './network/network-engagement.routes';
import { networkReportRoutes } from './network/network-report.routes';
import { communityPointCustomerRoutes } from './community/community-point-customer.routes';
import { communitySocialRoutes } from './community/community-social.routes';
import { communityCustomerPostRoutes } from './community/community-customer-posts.routes';
import { communityInteractionRoutes } from './community/community-interactions.routes';
import { communityReviewRoutes } from './community/community-reviews.routes';
import { communityCustomerMediaRoutes } from './community/community-customer-media.routes';
import { communityJourneyRoutes } from './tentaship-badges/community-journeys.routes';
import { communityPlatformFeedbackRoutes } from './community/community-platform-feedback.routes';
import { platformCommunityCustomerMediaRoutes } from './platform/community-customer-media-moderation.routes';
import { communityNotificationRoutes } from './community/community-notifications.routes';
import { communityReviewResponseRoutes } from './community/community-review-responses.routes';
import { platformCommunityCustomerPostRoutes } from './platform/community-customer-post-moderation.routes';
import { orphanCustomerRoutes } from './orphan-settlement/orphan-customer.routes';
import { orphanSettlementCustomerRoutes } from './orphan-settlement/orphan-settlement-customer.routes';
import { settlementBusinessRoutes } from './orphan-settlement/settlement-business.routes';
import { OrphanSettlementTerminationService } from './orphan-settlement/orphan-settlement-termination.service';
import { createDb } from './db/client';
import { createRepositories } from './repositories';
import { createSentimentService } from './sentiment/sentiment.service';
import { createSummaryService } from './sentiment/summary.service';
import { enqueueSummaryGeneration } from './sentiment/sentiment-job';
import { enqueueEscalation } from './feedback/critical-alert-job';
import { computePeriodRange, formatPeriodLabel, type PeriodType } from './sentiment/period';
import { createEmailService } from './notifications/email.service';
import { createSmsService } from './customer-auth/sms.service';
import { NotificationDeliveryService } from './notifications/notification-delivery.service';
import { NotificationService } from './notifications/notification.service';
import { computeRetryDelaySeconds } from './lib/backoff';
import { notifyOps, alertOnFailure } from './lib/ops-alert';
import { SubscriptionLifecycleService } from './billing/subscription-lifecycle.service';
import { runStripeEvidenceHeartbeat } from './billing/stripe-evidence';

// Durable Object classes must be exported from the Worker's main module for
// wrangler to find them (see wrangler.toml's durable_objects.bindings /
// migrations entries, and auth/password-hasher.do.ts's own doc comment).
export { PasswordHasherDurableObject } from './auth/password-hasher.do';
// The email-auth rate limiter's Durable Object class. Exporting it binds nothing: a namespace binding is infrastructure
// the owner provisions at activation review (customer-auth/CUSTOMER_AUTH_S2_R2_READINESS.md).
export { CustomerEmailRateLimit } from './customer-auth/customer-email-rate-limit';

/**
 * Root Hono application for the Echo Grid Feedback CEP API.
 *
 * /health stays unversioned and outside the /api/v1 sub-app on purpose: it's
 * an infrastructure probe (load balancers, uptime monitors) hit far more
 * often than real traffic, so it skips CORS/rate-limit/security-header
 * middleware rather than paying their cost or risking a monitor tripping
 * the rate limiter. Everything else is mounted under /api/v1.
 *
 * All errors -- thrown AppErrors and unexpected ones alike -- flow through
 * errorHandler (lib/error-handler.ts), so every response uses the same
 * { success, data } / { success, error } envelope (lib/response.ts).
 */
const app = new Hono<{ Bindings: Bindings }>();

app.onError(errorHandler);
// Security headers belong on every response, including the unversioned
// health probe and Stripe webhook. Keeping this at the root prevents new
// routes from silently shipping without the baseline policy.
app.use('*', secureHeaders());
app.use('*', requestTrace);

app.get('/health', (c) =>
  c.json({
    status: 'ok',
    service: 'echo-grid-feedback-api',
    environment: c.env.ENVIRONMENT,
    timestamp: new Date().toISOString(),
  }),
);

// Billing Block 8 -- unversioned and outside /api/v1 for the same reason
// /health is: Stripe calls this unauthenticated and its own signature check
// is the security boundary, so it skips CORS/rate-limit/auth entirely
// rather than paying their cost or fighting a body-already-consumed
// conflict with global middleware. See stripe-webhook.routes.ts.
app.route('/webhooks/stripe', stripeWebhookRoutes);

const api = new Hono<{ Bindings: Bindings }>();

api.use('*', requestId());
api.use(
  '*',
  cors({
    // Reads the allow-list from ALLOWED_ORIGINS (config/env.ts's Bindings,
    // wrangler.toml's [vars]) instead of a hardcoded array -- a new
    // environment's origin is now a config edit + redeploy, not an
    // application-code change. Hono's cors() origin callback receives the
    // request Context as its second argument specifically so cases like
    // this can read c.env per request (confirmed against Hono's own docs,
    // 2026-07-11) -- this is NOT evaluated once at startup, so it always
    // reflects the currently-deployed value. Fails closed (empty allow-list,
    // not "allow everything") if ALLOWED_ORIGINS is ever unset.
    // Parsing moved to lib/allowed-origins.ts once the billing redirect
    // validator became a second consumer of this same list. Two independent
    // parsers of one security-relevant config value is a hole waiting to
    // open: an origin this layer rejects but that validator accepts.
    origin: (origin, c) => {
      const allowed = parseAllowedOrigins(c.env.ALLOWED_ORIGINS);
      return allowed.includes(origin) ? origin : null;
    },
    allowHeaders: ['Content-Type', 'Authorization', 'X-Business-Id', 'X-Branch-Id'],
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE'],
    exposeHeaders: [TRACE_HEADER],
  }),
);
// TPAS-B: one shared READ-ONLY connection per request for authenticate/resolveTenantContext (and opted-in read-only GET handlers).
api.use('*', requestDbScope);
api.use('*', globalApiRateLimit());
// CASHIER-PWA-01 C2: refuse a cashier-scoped token on every route that is not on the explicit allow-list, before any
// handler runs. Mounted on the whole router so routes added later are denied by default.
// SEC-CASHIER-R1 (F2): the audit middleware is mounted BEFORE the guard, so a refusal thrown by the guard (and by
// everything after it) passes through the audit recorder and leaves a security event.
api.use('*', auditTrail);
api.use('*', cashierScopeGuard);

api.route('/auth', authRoutes);
api.route('/cashier-sessions', cashierSessionRoutes);
api.route('/cashier-accounts', cashierAccountRoutes);
// BIZ-CLOSE-01: owner closure REQUEST (record only; processing is blocked). Owner-only (business:delete) with a fresh password proof.
api.route('/business-closure', businessClosureRoutes);
// OWNER-INVITE-01: owner-issued customer invitations (cashier:manage, business-wide; never a cashier credential).
api.route('/customer-invitations', customerInvitationRoutes);
api.route('/cashier-activity', cashierActivityRoutes);
api.route('/businesses', businessRoutes);
// SPLIT 09: own-business participation visibility; this route is read-only and fail-closed by absence of an enrollment row.
api.route('/b2b', b2bRoutes);
api.route('/business-categories', businessCategoryRoutes);
api.route('/team', teamRoutes);
api.route('/branches', branchRoutes);
// Continuing Development Block 4.3.1 (S5.3) -- a second file at the same
// prefix, same "two files, one prefix, split by concern" precedent as the
// platform/billing route pairs below. See visit-session.routes.ts's own
// doc comment for why this isn't folded into branchRoutes.
api.route('/branches', visitSessionRoutes);
api.route('/qr', qrRoutes);
api.route('/public/businesses', publicBusinessDirectoryRoutes);
// LEGAL-CENTER-01A: anonymous reads of PUBLISHED legal documents only; governance below is platform admin only.
api.route('/public/legal', publicLegalDocumentRoutes);
api.route('/feedback', feedbackRoutes);
api.route('/feedback-forms', feedbackFormRoutes);
api.route('/customer-auth', customerAuthRoutes);
// Existing phone-only customer credential linking stays isolated and is generic 404 unless both auth gates are exactly true.
api.route('/customer-auth', customerEmailLinkComposition);
// S5-01: email registration and login. DISABLED BY DEFAULT: every /customer-auth/email/* path is a generic 404 unless
// CUSTOMER_EMAIL_AUTH_ENABLED is exactly "true"; when on, any missing setting answers 503 (no defaults, no fallback).
api.route('/customer-auth', customerEmailAuthComposition);
// S5-03: refresh and logout for rotating customer sessions, same gate, Web Worker only.
api.route('/customer-session', customerSessionLifecycleComposition);
// CUST-DEL-01: customer "Delete my account data" request (same gate as the session lifecycle; nothing is erased here).
api.route('/customer-account', customerDeletionComposition);
// S4-03: account recovery. DISABLED BY DEFAULT: every path is a generic 404 unless CUSTOMER_RECOVERY_ENABLED is exactly "true".
api.route('/customer-recovery', customerRecoveryRoutes);
api.route('/customer-memberships', customerMembershipRoutes);
api.route('/customer-language', customerLanguageRoutes);
// UGS-02: the caller's own guidance progress (staff per user and business; customer per customer). UI state only.
api.route('/customer-guidance-progress', customerGuidanceProgressRoutes);
api.route('/staff-guidance-progress', staffGuidanceProgressRoutes);
api.route('/customer-sanction-appeals', customerSanctionAppealRoutes);
api.route('/customer-appeal-access', customerAppealAccessRoutes);
// TSH-OD-02: redesigned Tentaship Shuffle (non-prize discovery). DISABLED BY DEFAULT: generic 404 unless TENTASHIP_SHUFFLE_DISCOVERY_ENABLED is exactly "true".
api.route('/customer-discovery', customerDiscoveryRoutes);
api.route('/business-discovery', businessDiscoveryRoutes);
// QUALITY-01: platform "Report an issue". DISABLED BY DEFAULT: generic 404 unless QUALITY_REPORTS_ENABLED is exactly "true".
api.route('/customer-quality-reports', customerQualityReportRoutes);
api.route('/staff-quality-reports', staffQualityReportRoutes);
api.route('/public-quality-reports', publicQualityReportRoutes);
api.route('/platform/quality-reports', platformQualityReportRoutes);
// I18N-GOV-02C/02E/02F: translation notice and governance. DISABLED BY DEFAULT: generic 404 unless TRANSLATION_NOTICE_ENABLED / TRANSLATION_GOVERNANCE_ENABLED is exactly "true".
api.route('/customer-translation-notice', customerTranslationNoticeRoutes);
api.route('/staff-translation-notice', staffTranslationNoticeRoutes);
api.route('/platform/translation-governance', platformTranslationGovernanceRoutes);
api.route('/customer-profile', customerProfileRoutes);
api.route('/business-appearance', businessAppearanceRoutes);
// A11: business side of the BDPN public profile workflow (draft, submit, withdraw, republish).
api.route('/business-profile', businessProfileRoutes);
api.route('/business-verification', businessVerificationRoutes);
api.route('/customer-identity-links', customerIdentityLinkRoutes);
api.route('/identity-links', staffIdentityLinkRoutes);
api.route('/consents', consentRoutes);
// LEGAL-CENTER-01H: customer Privacy and Consent Preferences. Generic 404 unless PRIVACY_CENTER_ENABLED === 'true'; needs migration 0158 for request intake.
api.route('/privacy-center', privacyCenterRoutes);
// Customer subtrees must precede staff wildcard middleware at the parent.
// Hono runs matching middleware in registration order; /loyalty/* also
// matches /loyalty/me/* and must not verify customer JWTs as staff.
api.route('/loyalty/me', loyaltyCustomerRoutes);
api.route('/loyalty', loyaltyRoutes);
api.route('/staff-mfa', staffMfaRoutes);
// CCP-04: card-design management (visual only). Generic 404 unless CARD_DESIGNS_ENABLED === 'true'; needs migration 0123.
api.route('/loyalty-card-designs', cardDesignRoutes);
// D12-MASTER-R02: restricted family runtimes. Each path is a generic 404 unless its own control is exactly 'true'; needs migration 0213.
api.route('/loyalty-families', familySettingsRoutes);
api.route('/loyalty-referrals', referralRoutes);
api.route('/loyalty-cashback', cashbackRoutes);
api.route('/loyalty-memberships', membershipRoutes);
api.route('/loyalty-coalitions', coalitionRoutes);
// CCP-03: CRM customer directory (read model, no contact details). Generic 404 unless CRM_DIRECTORY_ENABLED === 'true'; no migration.
api.route('/crm', crmDirectoryRoutes);
// CONT-04: RFM configuration and segments. Generic 404 unless CUSTOMER_INTELLIGENCE_ENABLED === 'true'; needs migration 0125.
api.route('/customer-intelligence', rfmRoutes);
// CONT-05: promotion preview (calculation only; nothing stored or awarded). Generic 404 unless LOYALTY_PROMOTIONS_ENABLED === 'true'; no migration.
api.route('/loyalty-promotions', promotionRoutes);
// CONT-07: automation workflows and runs (no event-injection route). Generic 404 unless AUTOMATION_ENABLED === 'true'; needs migration 0126.
api.route('/automation', automationRoutes);
// CONT-20: business image upload/retrieval. Generic 404 unless BUSINESS_ASSETS_ENABLED === 'true'; writes need an ASSET_BUCKET binding (none provisioned).
api.route('/business-assets', businessAssetRoutes);
// CONT-12: business campaigns and customer marketing consent (synthetic delivery only). Generic 404 unless COMMUNICATIONS_ENABLED === 'true'; needs migration 0127.
api.route('/loyalty-analytics', loyaltyAnalyticsRoutes);
api.route('/integrations', integrationRoutes);
api.route('/communications', communicationRoutes);
api.route('/customer-communications', customerCommunicationRoutes);
// CONT-16: kiosk terminals (staff) and the terminal's own /kiosk/checkin. Generic 404 unless KIOSK_ENABLED === 'true'; needs migration 0128.
api.route('/kiosk-terminals', kioskTerminalRoutes);
api.route('/kiosk', kioskRoutes);
// TCSA-01..08: commercial campaigns, publications and tickets. Generic 404 unless TCSA_COMMERCIAL_ENABLED === 'true'; needs migration 0199 and an Owner-approved commercial grant.
api.route('/tcsa', tcsaRoutes);
api.route('/customer-tcsa', tcsaCustomerRoutes);
// TCSA-09: platform review of community and network campaigns. Generic 404 unless TCSA_COMMERCIAL_ENABLED and TCSA_EXTENDED_AUDIENCES_ENABLED are both "true"; needs migration 0201.
api.route('/platform/tcsa-reviews', tcsaReviewRoutes);
api.route('/analytics', analyticsRoutes);
api.route('/notifications', notificationsRoutes);
api.route('/operational-inbox', businessOperationalInboxRoutes);
api.route('/guided', guidedRoutes);
api.route('/platform/operational-inbox', platformOperationalInboxRoutes);
api.route('/messaging/me', messagingCustomerRoutes);
api.route('/messaging', messagingRoutes);
// Continuing Development Block 5.1 (S7.1 minimal manual review) -- reads
// fraud_signals (Block 3.1), which every detector since (3.2, 4.1, 4.3.2)
// has been writing to with no staff-facing surface until now.
api.route('/fraud-signals', fraudSignalRoutes);
// Customer survey routes must precede the staff survey router: /surveys/* would otherwise
// run staff authentication for /surveys/me/* just like the loyalty customer/staff split.
api.route('/surveys/me', surveyCustomerRoutes);
api.route('/community/me', communityCustomerRoutes);
// BCOMM-01: read-only rollout status for the business Community hub (business-wide managers only; data-free).
api.route('/community/business', communityBusinessRoutes);
api.route('/community/social', communitySocialRoutes);
api.route('/community/posts', communityCustomerPostRoutes);
api.route('/community/interactions', communityInteractionRoutes);
api.route('/community/reviews', communityReviewRoutes);
api.route('/community/media', communityCustomerMediaRoutes);
api.route('/community/journeys', communityJourneyRoutes);
api.route('/community/notifications', communityNotificationRoutes);
api.route('/community/platform-feedback', communityPlatformFeedbackRoutes);
api.route('/community/business-reviews', communityReviewResponseRoutes);
// BCOMM-03: business-side post authoring. Mounted BEFORE the customer feed so staff authentication (not customer authentication) applies.
api.route('/network/business-posts', networkBusinessPostRoutes);
// BCOMM-04: customer follows of published businesses. Mounted before the feed router, which owns the rest of /network.
api.route('/network/follows', networkFollowRoutes);
// CP2-03: customer-facing bytes of approved business post images; visibility re-checked per request. Mounted before the feed router.
api.route('/network/post-images', networkPostImageRoutes);
api.route('/network/official-media', officialMediaFeedRoutes);
// BCOMM-05: a customer's explicit engagement with a visible business post (link opened). Customer-authenticated; no business role can write here.
api.route('/network/engagement', networkEngagementRoutes);
api.route('/network/reports', networkReportRoutes);
// COMMUNITY-01: read-only, customer-authenticated feed foundation. Empty source only (no approved publication policy).
api.route('/network', communityFeedRoutes);
api.route('/community-points/me', communityPointCustomerRoutes);
api.route('/orphan-claims/me', orphanCustomerRoutes);
api.route('/orphan-settlements', orphanSettlementCustomerRoutes);
api.route('/settlements', settlementBusinessRoutes);
api.route('/surveys', surveyRoutes);
api.route('/billing', billingRoutes);
api.route('/partner-credits/consent', partnerConsentRoutes);
api.route('/partner-continuity/capabilities', partnerCapabilityRoutes);
api.route('/platform/partner-capabilities', platformPartnerCapabilityRoutes);
api.route('/partner-continuity', partnerContinuityRoutes);
// Platform Admin Console (Blocks 2-3) -- cross-tenant, gated by
// requirePlatformRole, not resolveTenantContext. Two files, one prefix each,
// matching the loyalty/loyalty-customer split's precedent of separate route
// files per concern within the same feature.
api.route('/platform/businesses', platformBusinessRoutes);
// SPLIT 09: platform-admin read-only enrollment oversight; no terms activation or moderation writes are exposed here.
api.route('/platform/b2b', platformB2bRoutes);
api.route('/platform/customers', platformCustomerRoutes);
// NGMP-02: platform segments (counts only; administrators).
api.route('/platform/segments', platformSegmentRoutes);
api.route('/platform/announcements', platformAnnouncementRoutes);
api.route('/business-announcements', businessAnnouncementRoutes);
api.route('/platform/staff', platformStaffAccessRoutes);
api.route('/platform/staff-mfa-recovery', platformStaffMfaRecoveryRoutes);
api.route('/platform/configuration', platformConfigGovernanceRoutes);
api.route('/platform/command-centre', platformCommandCentreRoutes);
api.route('/platform/command-centre', platformDepartmentOverviewRoutes);
api.route('/platform/audit-log', platformAuditLogRoutes);
// MSG-A8: platform-admin control of the new-conversation limit.
api.route('/platform/messaging-policy', platformMessagingPolicyRoutes);
// A11: platform review of submitted public profiles.
api.route('/platform/business-profiles', platformBusinessProfileModerationRoutes);
api.route('/platform/business-verifications', platformBusinessVerificationRoutes);
// Billing Block 10 -- two files, one prefix each, same split precedent as
// businesses/audit-log above.
api.route('/platform/billing/plans', platformBillingPlansRoutes);
api.route('/platform/billing/subscriptions', platformBillingSubscriptionsRoutes);
// NETWORK-01: platform moderation of official posts; every path is a generic 404 unless NETWORK_FEED_ENABLED === 'true'.
api.route('/platform/network-moderation', platformNetworkModerationRoutes);
api.route('/platform/legal', platformLegalDocumentRoutes);
api.route('/platform/community-posts', platformCommunityCustomerPostRoutes);
api.route('/platform/community-media', platformCommunityCustomerMediaRoutes);
api.route('/platform/community-point-rules', platformCommunityPointRulesRoutes);
api.route('/platform/community-point-ledger', platformCommunityPointLedgerRoutes);
api.route('/platform/community-points', platformCommunityPointAdjustmentRoutes);
// Community pilot allowlist: platform admins only; disabled unless COMMUNITY_MEMBERSHIP_PILOT_REQUIRED makes it matter (it never activates anything).
api.route('/platform/community-pilot', platformCommunityPilotRoutes);
api.route('/platform/orphan-settlements', platformOrphanSettlementRoutes);
// BIZ-CLOSE-01: read-only platform-admin visibility of closure requests.
api.route('/platform/business-closure', platformBusinessClosureRoutes);
// TB-02: Tentaship Badges definition administration (platform admin). Every path is a generic 404 unless TENTASHIP_BADGES_ENABLED === 'true'.
api.route('/platform/tentaship-badges', platformTentashipBadgeRoutes);
// TSH-03: Tentaship Shuffle campaign configuration (platform admin). Every path is a generic 404 unless TENTASHIP_SHUFFLE_ENABLED === 'true'. No participation or release exists.
api.route('/platform/shuffle', platformShuffleRoutes);
// TDP-02: Tentaship Drops sponsorship and inventory (platform admin, synthetic harness). Generic 404 unless TENTASHIP_DROPS_ENABLED === 'true'. No payments, sponsor or customer routes.
api.route('/platform/drops', platformDropsRoutes);
// TSH-04: synthetic selection -> allocation orchestration. Generic 404 unless BOTH TENTASHIP_SHUFFLE_ENABLED and TENTASHIP_DROPS_ENABLED === 'true'.
api.route('/platform/shuffle-drops', platformShuffleDropRoutes);
// TSH-08: synthetic fraud/dispute governance. Generic 404 unless TENTASHIP_SHUFFLE_ENABLED or TENTASHIP_DROPS_ENABLED === 'true'; each subject family needs its own control. No operator-assignment route.
api.route('/platform/governance', platformGovernanceRoutes);
// TB-03: customer and business badge reads + server-side evaluation. Generic 404 unless TENTASHIP_BADGES_ENABLED === 'true'.
api.route('/tentaship-badges/me', customerTentashipBadgeRoutes);
api.route('/tentaship-badges/business', businessTentashipBadgeRoutes);
// Operations diagnostics -- admin-only, and the only platform prefix that
// WRITES nothing and READS nothing. See ops.routes.ts for why it is gated
// tighter than audit-log (which admits all three roles).
api.route('/platform/ops', platformOpsRoutes);
api.route('/customer-support', customerSupportRoutes);
api.route('/business-support', businessSupportRoutes);
api.route('/platform/support', platformSupportRoutes);
api.route('/customer-complaints', customerComplaintRoutes);
api.route('/staff-complaints', staffComplaintRoutes);
api.route('/independent-governance', independentGovernanceRoutes);
// DEV-12: internal Stripe-read administrator API. Absent (404) unless explicitly enabled AND presented with the gateway token; always behind administrator-session authentication. See the route module.
api.route('/internal/stripe-read', internalStripeReadAdminRoutes);

app.route('/api/v1', api);

/**
 * Queue consumer for `echo-grid-feedback-jobs` (binding `JOBS`) -- added in
 * Sentiment Analytics Block 2, extended in Notifications Block 2 to handle
 * `send_notification` alongside the two sentiment job types (see
 * config/env.ts's `PlatformJob` union). One shared DB connection per batch
 * (not per message) since Hyperdrive-fronted Postgres connections are fast
 * to open but not free; a batch of up to 10 messages (wrangler.toml) sharing
 * one connection matches how a single HTTP request already does the same
 * thing per createDb() call.
 *
 * Explicit per-message ack()/retry() (not batch-level) so one malformed or
 * genuinely-failing message never blocks the rest of the batch from
 * succeeding -- consistent with SentimentService already degrading a single
 * classification failure to analysisStatus='failed' rather than throwing
 * all the way up; retry() here is for transient infra failures (Workers AI
 * hiccup, DB connection drop, email/SMS provider outage), not classification
 * or delivery errors, which are already handled and acked as "processed,
 * marked failed."
 *
 * S4 roadmap Block 6 (S4.3 "retry with bounded exponential backoff") --
 * retry() now passes an explicit, growing delaySeconds (lib/backoff.ts)
 * instead of retrying immediately with Cloudflare Queues' bare default.
 * Applies uniformly to every job type through this one shared catch block,
 * not just generate_summary's Anthropic calls -- see this block's own
 * completion notes for why a per-job-type schedule isn't justified today.
 */
/**
 * The dead-letter queue's name, which MUST match wrangler.toml's
 * [[queues.consumers]] entry exactly. Same drift hazard as the cron strings
 * below: a rename in one place and this branch silently never runs again.
 */
const DEAD_LETTER_QUEUE = 'echo-grid-feedback-jobs-dlq';

async function queue(batch: MessageBatch<PlatformJob>, env: Bindings, ctx: ExecutionContext): Promise<void> {
  // Both queues are bound to this one handler, so the batch says which it
  // came from. Checked first, before createDb: the dead-letter path must
  // work when the database is what failed.
  if (batch.queue === DEAD_LETTER_QUEUE) {
    await handleDeadLetterBatch(batch, env);
    return;
  }

  const { db, close } = await createDb(env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    const sentimentService = createSentimentService(repos, env.AI);
    const summaryService = createSummaryService(repos, env.ENVIRONMENT, env.ANTHROPIC_API_KEY, env.ANTHROPIC_MODEL, {
      // S4.2 spend-limit guardrails (Continuing Development S4, Block 1) --
      // raw wrangler [vars] are strings; parsed here, the one call site,
      // matching how ALLOWED_ORIGINS is also parsed at its point of use
      // rather than in config/env.ts.
      dailyLimitUsd: Number(env.ANTHROPIC_DAILY_SPEND_LIMIT_USD),
      monthlyLimitUsd: Number(env.ANTHROPIC_MONTHLY_SPEND_LIMIT_USD),
    });
    const notificationDelivery = new NotificationDeliveryService(
      repos,
      createEmailService(env.ENVIRONMENT, {
        apiKey: env.RESEND_API_KEY,
        fromAddress: env.RESEND_FROM_ADDRESS,
      }),
      createSmsService(env.ENVIRONMENT, {
        accountSid: env.TWILIO_ACCOUNT_SID,
        authToken: env.TWILIO_AUTH_TOKEN,
        fromNumber: env.TWILIO_FROM_NUMBER,
      }),
    );
    const notificationService = new NotificationService(repos, env.JOBS);

    for (const message of batch.messages) {
      try {
        if (!isPlatformJob(message.body)) {
          throw new Error('QUEUE_JOB_PAYLOAD_INVALID');
        }
        if (message.body.type === 'classify_feedback') {
          await sentimentService.classifyAndStore(message.body.feedbackId, message.body.businessId);
        } else if (message.body.type === 'generate_summary') {
          // Sentiment Analytics Block 3 -- shares this consumer rather than
          // a second queue, since both job types are lightweight, bounded
          // background work off the same feedback data; a second queue
          // would be infrastructure duplication with no isolation benefit
          // at this platform's current scale.
          const periodStart = new Date(message.body.periodStart);
          const periodEnd = new Date(message.body.periodEnd);
          await summaryService.generateForPeriod({
            businessId: message.body.businessId,
            branchId: message.body.branchId,
            periodType: message.body.periodType,
            periodStart,
            periodEnd,
            // Passed explicitly even though it is the default (audit P2-2).
            // This is the call site where the money consequence lives: the
            // notifyBusinessStaff call below and the ack() after it are in
            // this same try/catch, whose handler is message.retry(), so
            // before this guard a notification failure re-ran the whole
            // generation and paid Anthropic again. A reader of this file
            // should be able to see that retries are idempotent without
            // going to look up a default.
            onExisting: 'reuse',
          });

          // Notifications Block 3 -- fires only after generateForPeriod has
          // actually persisted the new feedback_summaries row. Filtered to
          // analytics:view holders (Owner/Admin/Manager) -- Staff doesn't
          // hold that permission by default, matching the same exclusion
          // already enforced on the analytics API itself.
          const business = await repos.businesses.findById(message.body.businessId);
          if (business) {
            await notificationService.notifyBusinessStaff(
              message.body.businessId,
              {
                eventType: 'summary_ready',
                businessName: business.name,
                periodLabel: formatPeriodLabel(periodStart, periodEnd),
              },
              'analytics:view',
            );
          }
        } else if (message.body.type === 'send_notification') {
          // Notifications Block 2 -- same "shares this consumer, not a new
          // queue" reasoning as generate_summary above.
          await notificationDelivery.deliver(message.body);
        } else if (message.body.type === 'process_official_media') {
          await new OfficialMediaJobService(db,env).process(message.body.jobId);
        } else if (message.body.type === 'escalate_critical_incident') {
          // Automated Feedback Sorting -- the per-incident half of critical
          // escalation; the sweep that decides WHICH incidents qualify runs
          // in `scheduled` below. Re-notifies (escalated:true framing) then
          // marks escalated so the same incident is never re-enqueued by a
          // later sweep -- markEscalated's own WHERE escalatedAt IS NULL
          // guard also makes this whole branch idempotent against an
          // at-least-once redelivery of this exact message.
          const incident = await repos.criticalIncidents.findById(
            message.body.incidentId,
            message.body.businessId,
          );
          if (incident && !incident.escalatedAt) {
            const [branch, business] = await Promise.all([
              repos.branches.findById(incident.branchId, incident.businessId),
              repos.businesses.findById(incident.businessId),
            ]);
            if (branch && business) {
              await notificationService.notifyBusinessStaff(
                incident.businessId,
                {
                  eventType: 'critical_feedback_alert',
                  businessName: business.name,
                  branchName: branch.name,
                  matchedSignals: incident.matchedSignals,
                  escalated: true,
                },
                'feedback:manage',
              );
            }
            await repos.criticalIncidents.markEscalated(incident.id);
          }
        }
        message.ack();
      } catch {
        console.error('Background job failed:', {
          messageId: message.id,
          ...describeQueueFailure(message.body, message.attempts),
        });
        message.retry({ delaySeconds: computeRetryDelaySeconds(message.attempts) });
      }
    }
  } finally {
    ctx.waitUntil(close());
  }
}

/**
 * The daily trigger, named because two unrelated jobs now key off it: the
 * daily feedback summary below, and the otp_codes prune. Declared once so
 * the map entry and the prune's own check cannot drift apart -- a class of
 * bug this file is already exposed to, since every one of these strings
 * must match wrangler.toml's [triggers] exactly or the work silently stops
 * happening with no failed request to notice.
 */
const DAILY_CRON = '0 0 * * *';

const CRON_PERIOD_MAP: Record<string, PeriodType> = {
  [DAILY_CRON]: 'daily',
  '0 0 * * 1': 'weekly',
  '0 0 1 * *': 'monthly',
};

/**
 * How long a terminal otp_codes row is kept before the daily prune deletes
 * it (Continuing Development, audit P1-4).
 *
 * Nothing in the login flow needs a row older than minutes: the request
 * cooldown window is 60 seconds and a code expires in 10 minutes
 * (customer-auth/otp.ts). Seven days is retained purely for abuse
 * investigation -- "how many codes did this number request last week" is
 * the question the audit's SMS-bombing finding raises, and it is
 * unanswerable once the rows are gone. Shorten it freely; the only cost of
 * a smaller window is that visibility.
 */
const OTP_RETENTION_DAYS = 7;

// A P0_CRITICAL incident un­acknowledged this long gets escalated -- see
// critical-alert-job.ts. 15 minutes against a 5-minute sweep interval means
// an incident is checked 2-3 times before crossing the threshold, so a
// sweep that happens to run a little late never causes a premature
// escalation right at the boundary.
const CRITICAL_ESCALATION_CRON = '*/5 * * * *';
const ESCALATION_WINDOW_MINUTES = 15;

/**
 * S4 roadmap Block 9 (S4.3) -- how long an ai_usage_log row may sit
 * 'pending' before the sweep below treats it as abandoned.
 *
 * Deliberately its own constant rather than reusing
 * ESCALATION_WINDOW_MINUTES above, despite both being "15-ish minute"
 * windows on the same cron: that one encodes how long a *human* may take to
 * acknowledge an incident, this one how long a *machine* attempt could
 * still plausibly be in flight. They would drift apart for entirely
 * unrelated reasons, and sharing a constant would silently couple a
 * staffing decision to an infrastructure timeout.
 *
 * 30 minutes is roughly two orders of magnitude beyond any legitimate
 * attempt: generateForPeriod is five concurrent reads plus one Anthropic
 * call, and Cloudflare's own wall-clock ceiling for an invocation is far
 * below this anyway -- so a row this old cannot still be running, whatever
 * happened to it. Erring long costs only detection latency (the sweep runs
 * every 5 minutes regardless); erring short would risk marking a live
 * attempt abandoned and then having it resolve() afterwards, which the
 * `status = 'pending'` guard would reject, leaving a real success recorded
 * as abandoned and its cost permanently missing from the ledger.
 */
const STALE_PENDING_MINUTES = 30;

/**
 * Cron consumer (wrangler.toml [triggers]) -- fires the daily/weekly/monthly
 * automatic summary rollup, and separately the critical-incident escalation
 * sweep. Deliberately thin in both cases: it only enqueues jobs (paginating
 * through every business/incident so this scales past however many fit in
 * one page, per "design for global scale"); the actual work happens in
 * `queue` above, on the same retry/DLQ infrastructure as every other
 * background job, not a separate one-off code path.
 *
 * A day that matches more than one registered cron expression (e.g. every
 * Monday matches both "0 0 * * *" and "0 0 * * 1") correctly fires this
 * function once per matching expression, as separate invocations each with
 * their own `event.cron` -- not a conflict, and not de-duplicated: a Monday
 * genuinely produces both a daily and a weekly feedback_summaries row, by
 * design (S4.1 roadmap Block 3).
 */
async function scheduled(event: ScheduledController, env: Bindings, ctx: ExecutionContext): Promise<void> {
  if (event.cron === CRITICAL_ESCALATION_CRON) {
    // Two independent sweeps share this cron rather than registering a
    // fourth trigger -- both are cheap, neither depends on the other, and
    // "every 5 minutes" is already the right cadence for each. They are
    // deliberately NOT awaited together in one waitUntil: a failure in
    // either must not prevent the other from running, and Promise.all
    // would short-circuit on the first rejection.
    // Wrapped so a rejection becomes a named alert instead of an unhandled
    // rejection: waitUntil does not report one anywhere a human would see.
    ctx.waitUntil(
      alertOnFailure(
        env,
        {
          event: 'cron.critical_escalation_sweep_failed',
          severity: 'critical',
          message: 'The critical-incident escalation sweep failed. P0 incidents may not be escalating.',
          detail: { cron: event.cron },
        },
        () => sweepUnacknowledgedCriticalIncidents(env),
      ),
    );
    ctx.waitUntil(
      alertOnFailure(
        env,
        {
          event: 'cron.stale_ai_usage_sweep_failed',
          severity: 'warning',
          message: 'The stale-pending ai_usage_log sweep failed.',
          detail: { cron: event.cron },
        },
        () => sweepStalePendingAiUsage(env),
      ),
    );
    // HETA-01-F1 heartbeat (E.3). A no-op unless STRIPE_EVIDENCE_CAPTURE is set, so a deployment that has not
    // applied migration 0045 and left the flag unset never touches the evidence tables. Its own waitUntil: a
    // failure here must not stop the sweeps above or below, and is alerted by name.
    ctx.waitUntil(
      alertOnFailure(
        env,
        {
          event: 'cron.stripe_evidence_heartbeat_failed',
          severity: 'critical',
          message: 'The Stripe evidence heartbeat failed. A heartbeat gap will open an uncertified coverage window.',
          detail: { cron: event.cron },
        },
        async () => {
          await runStripeEvidenceHeartbeat(env, event.scheduledTime);
        },
      ),
    );
    ctx.waitUntil(
      alertOnFailure(
        env,
        {
          event: 'cron.orphan_settlement_expiry_sweep_failed',
          severity: 'warning',
          message: 'The orphan-settlement expiry sweep failed.',
          detail: { cron: event.cron },
        },
        () => sweepExpiredOrphanSettlements(env),
      ),
    );
    // OD-33: records the `expire` decision for lapsed verifications (a no-op until migration 0135 is applied). Its own waitUntil, alerted by name.
    ctx.waitUntil(
      alertOnFailure(
        env,
        { event: 'cron.verification_expiry_sweep_failed', severity: 'warning', message: 'The business verification expiry sweep failed.', detail: { cron: event.cron } },
        async () => {
          const { db, close } = await createDb(env.HYPERDRIVE);
          try { await sweepExpiredVerifications(db); } finally { await close(); }
        },
      ),
    );
    // TCSA-09F: expires campaigns whose window ended; a no-op unless TCSA_COMMERCIAL_ENABLED is exactly "true". Its own waitUntil.
    ctx.waitUntil(
      alertOnFailure(
        env,
        { event: 'cron.tcsa_expiry_sweep_failed', severity: 'warning', message: 'The commercial campaign expiry sweep failed.', detail: { cron: event.cron } },
        async () => { await sweepTcsaExpiry(env); },
      ),
    );
    // CONT-14: a no-op unless AUTOMATION_ENABLED is exactly "true"; synthetic executor only. Its own waitUntil so it can never stop the sweeps above.
    ctx.waitUntil(
      alertOnFailure(
        env,
        { event: 'cron.automation_sweep_failed', severity: 'warning', message: 'The automation sweep failed.', detail: { cron: event.cron } },
        async () => { await sweepAutomation(env); },
      ),
    );
    return;
  }

  if (event.cron === DAILY_CRON) {
    // Shares the daily trigger rather than registering a fifth one, the
    // same reasoning the two 5-minute sweeps above already use. Its own
    // waitUntil, not awaited with the summary work below: a prune failure
    // must not stop summaries generating, and vice versa.
    ctx.waitUntil(
      alertOnFailure(
        env,
        {
          event: 'cron.otp_prune_failed',
          severity: 'warning',
          message: 'The otp_codes prune failed. The table will keep growing until it succeeds.',
          detail: { cron: event.cron },
        },
        () => pruneOldOtpCodes(env),
      ),
    );
  }

  const periodType = CRON_PERIOD_MAP[event.cron];
  if (!periodType) {
    // Critical, not a log line. This can only happen if wrangler.toml's
    // [triggers] and CRON_PERIOD_MAP above have drifted apart -- at which
    // point summary generation has silently stopped for every business,
    // with no failed request and no non-2xx anywhere to notice (audit
    // P3-4). Awaited rather than backgrounded: there is nothing else left
    // for this invocation to do.
    await notifyOps(env, {
      event: 'cron.unrecognized_expression',
      severity: 'critical',
      message: 'A cron fired that this Worker does not recognise. Summary generation may have stopped.',
      detail: { cron: event.cron, known: Object.keys(CRON_PERIOD_MAP) },
    });
    return;
  }

  const { periodStart, periodEnd } = computePeriodRange(periodType);
  const { db, close } = await createDb(env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    const PAGE_SIZE = 100;
    let offset = 0;

    for (;;) {
      const page = await repos.businesses.list({ limit: PAGE_SIZE, offset });
      if (page.length === 0) break;

      await Promise.all(
        page.map((business) =>
          enqueueSummaryGeneration(env.JOBS, {
            businessId: business.id,
            periodType,
            periodStart: periodStart.toISOString(),
            periodEnd: periodEnd.toISOString(),
          }),
        ),
      );

      if (page.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }
  } finally {
    ctx.waitUntil(close());
  }
}

/**
 * S4 roadmap Block 9 (S4.3 "mark processing pending or failed"). Moves
 * ai_usage_log rows that have been 'pending' longer than
 * STALE_PENDING_MINUTES to the terminal 'abandoned' state.
 *
 * Block 7 made a killed-mid-flight attempt *visible* as a stuck 'pending'
 * row instead of leaving no trace; nothing yet made it *terminal*, which
 * this closes. Until now such a row stayed pending forever -- resolve() is
 * only reachable from inside the very invocation that died, and a queue
 * retry writes a fresh row rather than adopting the orphan.
 *
 * The count is logged rather than merely discarded because it is the only
 * observable measure of how much spend the ledger may be under-counting
 * (see ai-usage-log.ts's 'abandoned' note for why the cost itself is left
 * NULL rather than estimated). A steady zero is the expected state; a
 * sustained non-zero count means invocations are dying mid-flight and is
 * worth investigating on its own, independently of the summaries it
 * affects.
 *
 * No throw on failure: this runs inside waitUntil on a 5-minute cron, so a
 * transient database error simply means the next run picks up the same
 * rows -- they are, by definition, not going anywhere.
 */
async function sweepExpiredOrphanSettlements(env: Bindings): Promise<void> {
  const { db, close } = await createDb(env.HYPERDRIVE);
  try {
    const result =
      await new OrphanSettlementTerminationService(db).expireDue(
        new Date(),
        100,
      );
    if (result.expired > 0) {
      console.log(
        `Expired ${result.expired} orphan settlement reservation(s).`,
      );
    }
    if (result.blocked > 0) {
      console.warn(
        `Blocked expiry for ${result.blocked} orphan settlement reservation(s) pending explicit claim policy.`,
      );
    }
  } finally {
    await close();
  }
}

async function sweepStalePendingAiUsage(env: Bindings): Promise<void> {
  const cutoff = new Date(Date.now() - STALE_PENDING_MINUTES * 60 * 1000);
  const { db, close } = await createDb(env.HYPERDRIVE);
  try {
    const abandoned = await createRepositories(db).aiUsageLog.abandonStalePending(cutoff);
    if (abandoned > 0) {
      // Counts only -- no business/branch identifiers, matching this
      // codebase's existing caution about what reaches logs.
      console.warn(
        `Abandoned ${abandoned} ai_usage_log row(s) still pending after ${STALE_PENDING_MINUTES} minutes.`,
      );
    }
  } finally {
    await close();
  }
}

/**
 * Deletes otp_codes rows past OTP_RETENTION_DAYS.
 *
 * The table had no delete path anywhere in src/ and grew one row per OTP
 * request forever, on the customer-login hot path (audit P1-4). This is the
 * codebase's only hard delete -- see the repository method for why a soft
 * delete is not available or wanted for this table.
 *
 * No throw on failure, matching sweepStalePendingAiUsage: this runs inside
 * waitUntil on a cron, and rows that were not deleted today are deleted
 * tomorrow. Logs a count only -- never a phone number, matching this
 * codebase's existing caution about what reaches logs.
 */
async function expireCardlessTrials(env: Bindings): Promise<void> {
  const { db, close } = await createDb(env.HYPERDRIVE);
  try {
    const transitioned = await new SubscriptionLifecycleService(
      createRepositories(db),
    ).expireCardlessTrials(new Date());
    if (transitioned > 0) {
      console.log(`Moved ${transitioned} expired card-less trial(s) to Free.`);
    }
  } finally {
    await close();
  }
}

async function pruneOldOtpCodes(env: Bindings): Promise<void> {
  const cutoff = new Date(Date.now() - OTP_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const { db, close } = await createDb(env.HYPERDRIVE);
  try {
    const deleted = await createRepositories(db).otpCodes.deleteCreatedBefore(cutoff);
    if (deleted > 0) {
      console.log(`Pruned ${deleted} otp_codes row(s) older than ${OTP_RETENTION_DAYS} days.`);
    }
  } finally {
    await close();
  }
}

async function sweepUnacknowledgedCriticalIncidents(env: Bindings): Promise<void> {
  const cutoff = new Date(Date.now() - ESCALATION_WINDOW_MINUTES * 60 * 1000);
  const { db, close } = await createDb(env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    const overdue = await repos.criticalIncidents.findUnacknowledgedOlderThan(cutoff);
    await Promise.all(
      overdue.map((incident) =>
        enqueueEscalation(env.JOBS, { incidentId: incident.id, businessId: incident.businessId }),
      ),
    );
  } finally {
    await close();
  }
}

/** Registered routes (method and full path), for the cashier allow-list introspection test. */
export function listRegisteredRoutes(): { method: string; path: string }[] {
  return app.routes.map((r) => ({ method: r.method, path: r.path }));
}

export default {
  fetch: app.fetch,
  queue,
  scheduled,
};

