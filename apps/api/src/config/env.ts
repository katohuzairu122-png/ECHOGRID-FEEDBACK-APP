import { z } from 'zod';
import type { SentimentJob } from '../sentiment/sentiment-job';
import type { SendNotificationJob } from '../notifications/notification-job';
import type { EscalateCriticalIncidentJob } from '../feedback/critical-alert-job';

/**
 * Every job type that can travel over the shared `JOBS` queue -- grows as
 * each domain (sentiment, notifications, and eventually loyalty
 * recalculation, per wrangler.toml's own binding comment) adds its own job
 * type. Each domain still exports its own narrowly-typed `enqueueX(queue:
 * Queue<ItsOwnJobType>, ...)` helper (sentiment-job.ts, notification-job.ts)
 * -- a `Queue<PlatformJob>` binding is assignable to each of those narrower
 * parameter types via normal contravariant function-parameter typing, so
 * nothing at the call sites needs to change as this union grows.
 */
export type PlatformJob = SentimentJob | SendNotificationJob | EscalateCriticalIncidentJob | {type:'process_official_media';jobId:string};

/**
 * Wrangler resource + secret bindings available on `c.env` for every request.
 * Mirrors apps/api/wrangler.toml -- keep both in sync when a binding changes.
 * Regenerate a reference copy anytime with `pnpm --filter @echo-grid-feedback/api types`.
 */
export interface Bindings {
  /** Non-secret config, set via wrangler.toml [vars]. */
  ENVIRONMENT: 'development' | 'staging' | 'production';

  /** Secrets, declared in wrangler.toml [secrets].required, set via `wrangler secret put`. */
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;

  /** ACCESS-SEC-01A: disabled unless the deployment explicitly opts in with
   * the exact string 'true'. V1 owner ruling D1 does NOT authorize opt-in.
   * Keep optional to preserve old environments; absent means disabled. */
  PLATFORM_IMPERSONATION_ENABLED?: string | undefined;
  /** GOV-ENG-07/08 default-off; support is hard-limited to disposable development. */
  GOV_ENG_TRACE_ENABLED?: string | undefined;
  GOV_ENG_FAILURE_EVIDENCE_ENABLED?: string | undefined;
  GOV_ENG_FAILURE_EVIDENCE?: KVNamespace | undefined;
  GOV_ENG_APPEALS_SYNTHETIC_ENABLED?: string | undefined;
  GOV_ENG_INDEPENDENT_REVIEW_GRANTS?: string | undefined;
  GOV_ENG_RELEASE_SHA?: string | undefined;
  GOV_ENG_SUPPORT_SYNTHETIC_ENABLED?: string | undefined;
  GOV_OPS_CONFIDENTIAL_ENABLED?: string | undefined;
  GOV_OPS_REVIEW_GRANTS?: string | undefined;
  GOV_OPS_IDENTITY_ATTESTATIONS?: string | undefined;
  GOV_OPS_TEXT_EVIDENCE_ENABLED?: string | undefined;
  GOV_OPS_TEXT_EVIDENCE_BUCKET?: R2Bucket | undefined;
  GOV_OPS_EVIDENCE_AUDIT_KEY?: string | undefined;
  GOV_OPS_LIVE_SUPPORT_ENABLED?: string | undefined;
  GOV_OPS_LIVE_APPEALS_ENABLED?: string | undefined;
  GOV_OPS_LIVE_CONFIDENTIAL_ENABLED?: string | undefined;
  GOV_OPS_ACTIVATION_APPROVAL?: string | undefined;
  GOV_OPS_HYPERDRIVE?: Hyperdrive | undefined;
  GOV_OPS_EXPECTED_BRANCH?: string | undefined;
  GOV_OPS_EXPECTED_DATABASE?: string | undefined;

  /** D2-FINAL (R4): OPTIONAL. When set to an integer >= 2, the onboarding analytics route suppresses groups smaller than this. Unset keeps the
   * existing behaviour. No value is chosen by the repository: the threshold is an Owner decision. An invalid value makes the route fail closed. */
  ONBOARDING_ANALYTICS_MIN_GROUP_SIZE?: string | undefined;

  /** B2B research release gate. No values are defined in source or Wrangler.
   * Results require an owner-approved disclosure policy version, a configured
   * minimum group size, and an explicit publication enablement value. */
  B2B_RESEARCH_MIN_GROUP_SIZE?: string | undefined;
  B2B_RESEARCH_DISCLOSURE_POLICY_VERSION?: string | undefined;
  B2B_RESEARCH_PUBLICATION_ENABLED?: string | undefined;
  B2B_CATALOGUE_ENABLED?: string | undefined;
  B2B_INQUIRIES_ENABLED?: string | undefined;
  /** B2B-ACTIVATION-01: exposes the platform step that makes an independently approved B2B terms version the active one.
   * Off unless exactly "true"; turning it on is a feature activation that needs the Owner's instruction (CLAUDE.md). */
  B2B_TERMS_ACTIVATION_ENABLED?: string | undefined;
  /** PCA-03-FINAL. Separate authorization required; absent by default. */
  PCA_CAPABILITY_ENROLLMENT_ENABLED?: string | undefined;

  /**
   * DEV-12 deployment restrictions for the internal Stripe-read administrator API (internal/stripe-read-admin.routes.ts). BOTH must be set for the routes to exist at all; otherwise every
   * request answers 404. Neither value grants any capability: they only decide whether the already-authenticated administrator surface is reachable on this deployment. Intentionally NOT in
   * wrangler.toml [secrets].required.
   */
  INTERNAL_STRIPE_READ_ADMIN_API?: string | undefined;
  /** Shared secret a trusted internal gateway presents in X-Internal-Gateway-Token (>= 32 chars). Independent of, and in addition to, administrator authentication. */
  INTERNAL_API_GATEWAY_TOKEN?: string | undefined;

  /** CUST-DEL-02: explicit opt-in for request/restore API after 0089 migration and legal copy approval. */
  CUSTOMER_DELETION_ENABLED?: string | undefined;

  /** Customer identity (Loyalty module) -- deliberately a separate secret
   * from the staff JWT_ACCESS_SECRET, so a leak of one token system never
   * compromises the other (see customer-auth/customer-jwt.ts). */
  CUSTOMER_JWT_SECRET: string;

  /** Signs/verifies QR tokens (Continuing Development Block 3.2, qr/qr-token.ts)
   * -- its own secret, same leak-isolation reasoning as CUSTOMER_JWT_SECRET
   * above. */
  QR_TOKEN_SECRET: string;
  /** Deliberately allowed to be `undefined` -- the first secret in this
   * interface without a guaranteed value, and deliberately so: S5.2 asks
   * for signing-key rotation support, and rotation only means something if
   * the outgoing secret can be ABSENT once the rotation window closes. Set
   * only during an active QR_TOKEN_SECRET rotation (see qr-token.ts's
   * verifyQrToken doc comment); leave unset otherwise. Not listed in
   * [secrets].required below -- wrangler's required-check would then
   * demand it always be set, which defeats the point.
   *
   * Typed as `string | undefined` on a REQUIRED key, not `?: string` --
   * with exactOptionalPropertyTypes on (tsconfig.base.json), an optional
   * (`?`) property can't be assigned a `string | undefined` value
   * explicitly (only omitted entirely), which doesn't fit how this value
   * actually flows: c.env.QR_TOKEN_SECRET_PREVIOUS is read and passed
   * through Pick<Bindings, ...> object literals at every QrCodeService call
   * site, not conditionally omitted. This form matches actual Workers
   * runtime behavior too -- an unset binding reads as `undefined`, not as a
   * genuinely absent key. */
  QR_TOKEN_SECRET_PREVIOUS: string | undefined;

  /** Salts device-signal/IP hashing for velocity + cooldown checks
   * (Continuing Development Block 4.1, S5.4/S5.5 -- fraud/velocity-tracker.ts).
   * Its own secret, same leak-isolation reasoning as QR_TOKEN_SECRET/
   * CUSTOMER_JWT_SECRET above -- and needed at all only because an IP or a
   * client-supplied device signal is low-entropy and guessable on its own;
   * without a secret salt, an attacker could precompute hashes for the
   * entire IPv4 space. No rotation-pair variant (unlike QR_TOKEN_SECRET):
   * every value this salts is scoped to a KV entry with a TTL measured in
   * minutes/hours (fraud/velocity-tracker.ts's *_COOLDOWN_SECONDS /
   * *_VELOCITY windows), not QR_TOKEN_SECRET's 365-day signed tokens, so a
   * rotation just means yesterday's counters age out on their own TTL --
   * there is nothing long-lived that would need a _PREVIOUS fallback to
   * keep verifying. */
  FRAUD_DETECTION_SALT: string;

  /** Twilio REST API credentials (customer-auth/sms.service.ts) -- called
   * via plain fetch(), not the Twilio Node SDK, whose Workers-runtime
   * compatibility is unverified. Unused when ENVIRONMENT !== 'production'
   * (ConsoleSmsService logs instead, see sms.service.ts). */
  TWILIO_ACCOUNT_SID: string;
  TWILIO_AUTH_TOKEN: string;
  TWILIO_FROM_NUMBER: string;
  /** Twilio Verify V2 Service SID (starts with VA). Production customer OTP
   * uses Verify so sender selection and delivery compliance stay with the
   * verification product rather than a provisioned Programmable SMS number. */
  TWILIO_VERIFY_SERVICE_SID: string;

  /** Anthropic API (Sentiment Analytics Block 3) -- powers the LLM-backed
   * summary/recommendation engine only, called via plain fetch() (see
   * sentiment/summary-generator.ts), same SDK-avoidance reasoning as Twilio.
   * Unused when ENVIRONMENT !== 'production' (ConsoleSummaryGenerator
   * substitutes, same pattern as ConsoleSmsService). */
  ANTHROPIC_API_KEY: string;
  /** Non-secret model identifier, [vars] not [secrets] -- kept swappable
   * without a code deploy. Confirm the current valid model string against
   * Anthropic's docs (docs.claude.com) before setting this in production;
   * not hard-coded here since model identifiers change over time. */
  ANTHROPIC_MODEL: string;
  /** S4.2 daily/monthly Anthropic spend-limit guardrails (Continuing
   * Development S4, Block 1) -- read and parsed with Number() at the one
   * call site (index.ts's queue consumer, building SummaryService's
   * SpendLimits) rather than pre-parsed here, same "Bindings are raw
   * wrangler values" convention ALLOWED_ORIGINS already follows. See
   * wrangler.toml's own comment on these two for the reasoning behind the
   * current default values. */
  ANTHROPIC_DAILY_SPEND_LIMIT_USD: string;
  ANTHROPIC_MONTHLY_SPEND_LIMIT_USD: string;

  /** Resend API (Notifications Block 2) -- transactional email delivery,
   * called via plain fetch(), same SDK-avoidance reasoning as Twilio/
   * Anthropic. Unused when ENVIRONMENT !== 'production' (ConsoleEmailService
   * substitutes, see notifications/email.service.ts). */
  RESEND_API_KEY: string;
  /** Non-secret sender identity, [vars] not [secrets] -- one platform-wide
   * "from" address for v1; per-business sender identity is future scope. */
  RESEND_FROM_ADDRESS: string;

  /** Stripe (Billing Block 8) -- the one deliberate exception to this
   * project's usual "plain fetch(), skip the SDK" rule; see billing/
   * stripe-client.ts's doc comment for why. Use a `sk_test_...` key in
   * development/staging (real API calls against Stripe's test mode, fake
   * money) -- there is no ConsoleStripeClient-style fallback the way
   * Twilio/Resend/Anthropic have one, because Checkout/Portal are real
   * hosted-page redirects with no meaningful way to fake a URL to redirect
   * to; Stripe's own test mode is the correct substitute instead. */
  STRIPE_SECRET_KEY: string;
  /** Signing secret for the /webhooks/stripe endpoint (a distinct value per
   * Stripe webhook endpoint you configure -- see the Stripe Dashboard's
   * Webhooks section, not the same value as STRIPE_SECRET_KEY). */
  STRIPE_WEBHOOK_SECRET: string;

  /** HETA-01-F1 durable Stripe event evidence. ALL OPTIONAL; unset or `off` = today's webhook behavior, unchanged.
   * See billing/stripe-evidence/capture.config.ts for meaning, limits and the Class S precondition rules. Secrets
   * (STRIPE_WEBHOOK_SECRET_PREVIOUS, EVIDENCE_KEK_KEYRING) are never provisioned by the repository. */
  STRIPE_EVIDENCE_CAPTURE?: string;
  STRIPE_PROJECTION_MODE?: string;
  STRIPE_ACCOUNT_ID?: string;
  STRIPE_EXPECTED_LIVEMODE?: string;
  STRIPE_WEBHOOK_SECRET_PREVIOUS?: string;
  EVIDENCE_KEK_KEYRING?: string;
  EVIDENCE_RETENTION_POLICY_VERSION?: string;
  EVIDENCE_RETENTION_DAYS?: string;
  EVIDENCE_MAX_BODY_BYTES?: string;
  EVIDENCE_L2_MAX_AGE_SECONDS?: string;
  EVIDENCE_LEASE_SECONDS?: string;

  /** Comma-separated list of allowed CORS origins for apps/web's deployed
   * domain(s) (e.g. "https://app.example.com,https://staging.example.com").
   * [vars], not [secrets] -- an allow-list of origins isn't sensitive, same
   * classification as RESEND_FROM_ADDRESS/ANTHROPIC_MODEL below. Moved out
   * of a hardcoded array in index.ts (was a standing TODO/known gap, see
   * docs/ARCHITECTURE.md's Risks) specifically so a new environment's origin
   * is a wrangler.toml [vars] edit, not an application-code change -- see
   * index.ts's cors() config for where this is read. Defaults to
   * "http://localhost:3000" in wrangler.toml's [vars] for local dev; this
   * type has no default because a genuinely missing value should fail
   * closed (no origins allowed) rather than silently allow everything. */
  ALLOWED_ORIGINS: string;

  /** Public origin of the deployed apps/web Worker, e.g.
   * "https://echo-grid.uk" -- used to build the link inside password-reset
   * emails (auth/password-reset.ts's buildResetLink). [vars], not [secrets]:
   * a public URL is not sensitive, same classification as ALLOWED_ORIGINS
   * above. Kept as its own value rather than parsed out of ALLOWED_ORIGINS,
   * which is a *list* of origins permitted to call the API and has no
   * defined "primary" entry -- picking one would be guesswork that silently
   * mails staging users a localhost link. */
  WEB_BASE_URL: string;

  /**
   * Where background-work failures are announced (lib/ops-alert.ts). A
   * Slack or Discord incoming webhook, a vendor ingest endpoint, or a
   * Worker of your own -- one payload shape serves all three.
   *
   * OPTIONAL, and typed `string | undefined` on a required key for the same
   * reason QR_TOKEN_SECRET_PREVIOUS is: an unset Workers binding reads as
   * `undefined` rather than an absent key, and with
   * exactOptionalPropertyTypes a `?:` property could not be passed through
   * the `Pick<Bindings, ...>` object literals notifyOps' callers use.
   *
   * Deliberately NOT in wrangler.toml's [secrets].required: the platform
   * must run without it. Unset, every alert still reaches Workers Logs via
   * console.error -- which is exactly where it went before this existed, so
   * leaving it unset is no worse than the status quo and setting it is the
   * whole improvement.
   *
   * A secret rather than a [vars] entry even though it is "just a URL": a
   * webhook URL IS the credential for its destination -- anyone holding it
   * can post to your incident channel. That makes it unlike ALLOWED_ORIGINS
   * and WEB_BASE_URL, which are public facts about the deployment.
   */
  OPS_ALERT_WEBHOOK_URL: string | undefined;

  /** Resource bindings, provisioned with the Cloudflare CLI (see README). */
  HYPERDRIVE: Hyperdrive;
  CACHE: KVNamespace;
  JOBS: Queue<PlatformJob>;

  /** Durable Object namespace for PasswordHasherDurableObject (auth/
   * password-hasher.do.ts) -- routes PBKDF2 hashing/verification here so
   * the compute runs on the DO's own CPU budget instead of the HTTP-
   * handling Worker's 10ms-on-Free-plan limit. See auth/pbkdf2-worker.ts
   * for the client side; never call the DO directly from a route. */
  PASSWORD_HASHER: DurableObjectNamespace;

  /** Workers AI (Sentiment Analytics Block 2) -- a native binding, not a
   * secret; no API key to provision. Used only for per-item sentiment
   * classification (sentiment/sentiment-classifier.ts). The LLM-backed
   * summary/recommendation engine (Block 3) is a separate external call,
   * not this binding -- Workers AI's catalog has no strong general-purpose
   * text-generation model suited to that job as of this writing. */
  AI: Ai;

  /** Rate limiting bindings (Block 7, extended in QR Engagement Block 2) --
   * namespace_id values are defined directly in wrangler.toml, not
   * provisioned via CLI. */
  /**
   * SEC-CASHIER-R2 F6 (optional): secret shared ONLY with the web Worker to sign the real client address it forwards in
   * `x-echo-client` (see lib/client-attribution.ts). Unset = the header is never trusted and the cashier auth throttles keep their previous per-IP behaviour.
   */
  CLIENT_ATTRIBUTION_SECRET?: string | undefined;
  /**
   * STG-SEC-02B (optional): the PREVIOUS attribution secret during a rotation. Honoured only while CLIENT_ATTRIBUTION_SECRET is
   * set; a header signed with either value verifies. Remove it once the web Worker signs with the new value.
   */
  CLIENT_ATTRIBUTION_SECRET_PREVIOUS?: string | undefined;
  AUTH_RATE_LIMITER: RateLimit;
  API_RATE_LIMITER: RateLimit;
  PUBLIC_RATE_LIMITER: RateLimit;
  /** Loyalty Block 2 -- deliberately stricter than PUBLIC_RATE_LIMITER: each
   * request costs real money (one SMS via Twilio), unlike a free feedback
   * submission, so the abuse budget is much smaller. */
  OTP_RATE_LIMITER: RateLimit;
  /** Guards POST /qr/:token/follow-up-question (qr.routes.ts) -- same
   * "this specific request costs real money" reasoning as OTP_RATE_LIMITER:
   * every successful call is a real Anthropic API charge, unlike a free
   * feedback submission or a rate-limited retry against it. */
  FOLLOWUP_QUESTION_RATE_LIMITER: RateLimit;
  /**
   * CUSTOMER-AUTH-01D-5: per-surface, per-dimension limiters for customer
   * authentication (customer-auth/customer-auth-rate-limit.ts). All OPTIONAL and
   * NOT declared in wrangler.toml yet: the namespace ids and budgets are owner
   * decisions (docs/architecture/builds/CUSTOMER-AUTH/CUSTOMER_AUTH_01D5_RATE_LIMITS.md).
   * The checker fails closed when one a route needs is absent.
   */
  CUSTOMER_AUTH_RL_OTP_REQUEST_PHONE?: RateLimit;
  CUSTOMER_AUTH_RL_OTP_REQUEST_SOURCE?: RateLimit;
  CUSTOMER_AUTH_RL_OTP_REQUEST_GLOBAL?: RateLimit;
  CUSTOMER_AUTH_RL_OTP_VERIFY_PHONE?: RateLimit;
  CUSTOMER_AUTH_RL_OTP_VERIFY_SOURCE?: RateLimit;
  CUSTOMER_AUTH_RL_PASSWORD_LOGIN_PHONE?: RateLimit;
  CUSTOMER_AUTH_RL_PASSWORD_LOGIN_SOURCE?: RateLimit;
  CUSTOMER_AUTH_RL_PASSWORD_LOGIN_PHONE_SOURCE?: RateLimit;
  CUSTOMER_AUTH_RL_PASSWORD_RECOVERY_PHONE?: RateLimit;
  CUSTOMER_AUTH_RL_PASSWORD_RECOVERY_SOURCE?: RateLimit;
  CUSTOMER_AUTH_RL_SESSION_REFRESH_SOURCE?: RateLimit;
  CUSTOMER_AUTH_RL_PASSWORD_CHANGE_CUSTOMER?: RateLimit;
  /**
   * CUSTOMER-AUTH-S4: DEDICATED HMAC secret for recovery codes and recovery cancel
   * tokens. Optional and NOT in wrangler.toml's required list: it is set per
   * environment with `wrangler secret put` only at activation. The recovery
   * services refuse to start without it (customer-auth/customer-recovery-config.ts).
   */
  CUSTOMER_RECOVERY_HMAC_SECRET?: string;
  /**
   * CUSTOMER-AUTH-S4-03: the explicit server-side gate for the account-recovery routes. Anything other than the exact
   * string "true" leaves every recovery path answering a generic 404. Not declared in wrangler.toml: it is turned on
   * per environment only at an authorized activation.
   */
  CUSTOMER_RECOVERY_ENABLED?: string;
  /** LEGAL-CENTER-01D: server-side gate for version-bound Terms acceptance at customer registration. Anything but "true" leaves registration unchanged. Not set in wrangler.toml; activation is the Owner's decision. */
  LEGAL_ACCEPTANCE_ENABLED?: string | undefined;
  /** LEGAL-CENTER-01G: server-side gate for version-bound Business Services Agreement acceptance at business creation. Anything but "true" leaves business creation unchanged. Not set in wrangler.toml; activation is the Owner's decision. Needs migration 0157. */
  BUSINESS_AGREEMENT_ENABLED?: string | undefined;
  /** LEGAL-CENTER-01H: customer Privacy and Consent Preferences. Disabled (generic 404) unless exactly "true". Needs migration 0158 for the request pathways. Not set in wrangler.toml; activation is the Owner's decision. */
  PRIVACY_CENTER_ENABLED?: string | undefined;
  /** LEGAL-CENTER-01E: server-side gate for the programme-specific disclosure recorded at loyalty join. Anything but "true" leaves the join unchanged. Not set in wrangler.toml; activation is the Owner's decision. */
  LOYALTY_JOIN_DISCLOSURE_ENABLED?: string | undefined;
  /** NETWORK-01: Network Feed feature flag. Disabled unless exactly "true". Not set in wrangler.toml. */
  NETWORK_FEED_ENABLED?: string;
  /** MEDIA-01-RBAC-01: official direct publishing for the verified platform owner and Owner-delegated publishers. Disabled unless exactly "true"; independent of NETWORK_FEED_ENABLED. Needs migrations 0163 and 0164. Not set in wrangler.toml; activation is the Owner's decision. */
  NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED?: string | undefined;
  /** Stateless official image/video validation only; default closed, no attachment storage or publishing. */
  NETWORK_OFFICIAL_MEDIA_PREFLIGHT_ENABLED?: string | undefined;
  NETWORK_OFFICIAL_ATTACHMENTS_ENABLED?: string | undefined;
  OFFICIAL_MEDIA_STORAGE_LIMIT_BYTES?: string | undefined;
  OFFICIAL_MEDIA_RETENTION_POLICY_VERSION?: string | undefined;
  /** Exact Owner-approved visual policy version; missing configuration never permits new attachments. */
  OFFICIAL_MEDIA_MODERATION_POLICY_VERSION?: string | undefined;
  /** P4E: dedicated private, isolated development bucket only; never bound by this change. */
  TIDCS_PRIVATE_AV_PREVIEW_ENABLED?: string;
  TIDCS_PRIVATE_AV_BUCKET?: import('../network/tidcs-av-preview').CandidateBucket;
  OFFICIAL_MEDIA_BUCKET?: import('../assets/r2-asset-store').R2BucketLike | undefined;
  OFFICIAL_MEDIA_PROCESSOR?: import('../network/official-media-provider').OfficialMediaServiceBinding | undefined;
  /** MEDIA-02E: customer direct publication after a screening PASS. Disabled unless exactly "true" and only while customer posts are open. Needs migration 0165. Not set in wrangler.toml; activation is the Owner's decision. */
  COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED?: string | undefined;
  /** TSH-03: Tentaship Shuffle control. Disabled unless exactly "true" (independent of Badges, Drops and Community). Not set in wrangler.toml. */
  TENTASHIP_SHUFFLE_ENABLED?: string | undefined;
  /** TSH-D02: the redesigned Tentaship Shuffle (non-prize business discovery). Its OWN control, independent of the retired prize-era TENTASHIP_SHUFFLE_ENABLED, Badges, Drops and Community. Disabled unless exactly "true"; absent from every committed config; activation is the Owner's decision. */
  TENTASHIP_SHUFFLE_DISCOVERY_ENABLED?: string | undefined;
  /** QUALITY-01: platform "Report an issue". Off unless exactly "true"; the Owner activates it. */
  QUALITY_REPORTS_ENABLED?: string | undefined;
  /** MASTER-05: report screenshot attachments. Exact "true" enables; default off. Needs EVIDENCE_BUCKET and migration 0190. */
  QUALITY_ATTACHMENTS_ENABLED?: string | undefined;
  /** MASTER-05: HTTPS endpoint of the malware scanner service (POST bytes, JSON {verdict}); absent means every attachment stays unserved. */
  ATTACHMENT_SCANNER_URL?: string | undefined;
  ATTACHMENT_SCANNER_TOKEN?: string | undefined;
  /** I18N-GOV-02C: the translation acknowledgement notice. Off unless exactly "true"; the Owner approves the wording and activates it. */
  TRANSLATION_NOTICE_ENABLED?: string | undefined;
  /** I18N-GOV-02E/02F: translation correction workflow and workspace. Off unless exactly "true"; the Owner activates it. */
  TRANSLATION_GOVERNANCE_ENABLED?: string | undefined;
  /** CCP-04: loyalty card-design routes. Disabled unless exactly "true" (independent of every other control). Needs migration 0123. Not set in wrangler.toml. */
  CARD_DESIGNS_ENABLED?: string | undefined;
  /** D12-MASTER-R02: each restricted loyalty family runtime has its OWN control. Exact "true" enables; default disabled; none is set in wrangler.toml. Need migration 0213. */
  /** D12-TRANSITION-RECONCILIATION-R01: gates the ONE canonical programme transition runtime (`/loyalty/programmes/:id/transition`). Exact "true" enables; default disabled. */
  LOYALTY_TRANSITIONS_ENABLED?: string | undefined;
  /** D12-TRANSITION-FINAL-R02: secret (>= 16 chars) that seals staff TOTP secrets at rest. Absent => the staff second factor is unavailable and every MFA-protected action fails closed. Set as a Worker secret, never in wrangler.toml. */
  MFA_ENCRYPTION_KEY?: string | undefined;
  REFERRAL_LOYALTY_ENABLED?: string | undefined;
  CASHBACK_LOYALTY_ENABLED?: string | undefined;
  SUBSCRIPTION_LOYALTY_ENABLED?: string | undefined;
  COALITION_LOYALTY_ENABLED?: string | undefined;
  /** LOYALTY-REDEEM-SCHEDULE-01: the programme redemption calendar. Exact "true" enables. Requires migration 0162. */
  LOYALTY_REDEMPTION_SCHEDULE_ENABLED?: string | undefined;
  /** CCP-03: CRM customer directory. Exact "true" enables; default off. */
  CRM_DIRECTORY_ENABLED?: string | undefined;
  /** LOY-CAM-01DE: disabled unless explicitly enabled after privacy and policy acceptance. */
  LOYALTY_ACCOUNT_REPORTS_ENABLED?: string | undefined;
  /** CONT-04: RFM customer intelligence. Exact "true" enables; default off. Needs migration 0125. */
  CUSTOMER_INTELLIGENCE_ENABLED?: string | undefined;
  /** MASTER-02c: customer sanction appeals and their administrative review. Exact "true" enables; default off. Not set in wrangler.toml. */
  CUSTOMER_APPEALS_ENABLED?: string | undefined;
  /** CONT-05: promotion preview routes (calculation only, no storage). Exact "true" enables; default off. */
  LOYALTY_PROMOTIONS_ENABLED?: string | undefined;
  /** CONT-07: automation workflows and runs (synthetic executor only). Exact "true" enables; default off. Needs migration 0126. */
  AUTOMATION_ENABLED?: string | undefined;
  /** CONT-20: business image upload/retrieval routes. Exact "true" enables; default off. Needs an ASSET_BUCKET binding to accept writes (none provisioned). */
  BUSINESS_ASSETS_ENABLED?: string | undefined;
  /** COM-LIVE-09: R2 bucket for customer post images. Intentionally NOT declared in wrangler.toml: no live bucket is provisioned without separate infrastructure authorisation. */
  CUSTOMER_MEDIA_BUCKET?: import('../assets/r2-asset-store').R2BucketLike | undefined;
  /** CONT-20: R2 bucket for business images. Intentionally NOT declared in wrangler.toml: no live bucket is provisioned without separate infrastructure authorisation. */
  ASSET_BUCKET?: import('../assets/r2-asset-store').R2BucketLike | undefined;
  /** OD-34: confidential business-verification documents. Exact "true" enables the evidence routes; default off. */
  VERIFICATION_EVIDENCE_ENABLED?: string | undefined;
  /** OD-34: a SEPARATE private R2 bucket for verification documents (never the public/marketing ASSET_BUCKET). None provisioned by this change. */
  EVIDENCE_BUCKET?: import('../assets/r2-asset-store').R2BucketLike | undefined;
  /** CONT-12: B2C campaigns and customer marketing consent (synthetic delivery only). Exact "true" enables; default off. Needs migration 0127. */
  COMMUNICATIONS_ENABLED?: string | undefined;
  /** CONT-18: read-only loyalty analytics (verified vs estimate vs engagement). Exact "true" enables; default off. Needs no migration. */
  LOYALTY_ANALYTICS_ENABLED?: string | undefined;
  /** CONT-16: kiosk terminals and /kiosk check-in. Exact "true" enables; default off. Needs migration 0128 and KIOSK_CREDENTIAL_PEPPER. */
  KIOSK_ENABLED?: string | undefined;
  /** TCSA-01..08: commercial campaigns, publications and tickets. Exact "true" enables; default off. Needs migration 0199 and an Owner-approved commercial grant. */
  /** HFR-11-R03: closed by default; the platform-issued Community Point (Network Points) model is withdrawn. */
  COMMUNITY_POINT_ISSUANCE_ENABLED?: string | undefined;
  /** HFR-12F: isolated operator-assisted identity merge execution. Closed in every deployed environment in code; honoured only locally and in tests. No route exists. */
  IDENTITY_MERGE_EXECUTION_ENABLED?: string | undefined;
  TCSA_COMMERCIAL_ENABLED?: string | undefined;
  /** TCSA-09: release of community and network campaigns (screening + independent approval). Exact "true" enables; default off; the public audience is never enabled by it. */
  TCSA_EXTENDED_AUDIENCES_ENABLED?: string | undefined;
  /** CONT-16: secret pepper (at least 32 characters) for the keyed hash of kiosk terminal credentials. Not in wrangler.toml; without it kiosk routes answer 503. */
  KIOSK_CREDENTIAL_PEPPER?: string | undefined;
  /** CONT-17: integrations management (connection state + credential reference names; no provider is contacted). Exact "true" enables; default off. Needs migration 0129. */
  INTEGRATIONS_ENABLED?: string | undefined;
  /** CONT-19: route-level plan entitlement enforcement for gated CCP features. Exact "true" enforces (fail closed until the Owner approves a plan mapping); default off = no change. */
  ENTITLEMENT_ENFORCEMENT_ENABLED?: string | undefined;
  /** Starter customer capacity (150 unique enrolled customers per business). Exact "true" enforces; default off. Independent of ENTITLEMENT_ENFORCEMENT_ENABLED. Not set in wrangler.toml. */
  STARTER_CAPACITY_ENFORCEMENT_ENABLED?: string | undefined;
  TENTASHIP_DROPS_ENABLED?: string | undefined;
  /** TB-02: Tentaship Badges control. Disabled unless exactly "true" (independent of every Community control). Not set in wrangler.toml. */
  TENTASHIP_BADGES_ENABLED?: string | undefined;
  /** BCOMM-03: business post authoring/submission control. Disabled unless exactly "true". Not set in wrangler.toml. */
  /** COM-LIVE-01: independent controls for the controlled social network. Each is disabled unless exactly "true", is never set in a committed config, and none reuses NETWORK_FEED_ENABLED as its sole authorization. See community/community-social-controls.ts. */
  COMMUNITY_PROFILES_DISCOVERY_ENABLED?: string | undefined;
  COMMUNITY_CUSTOMER_FOLLOWING_ENABLED?: string | undefined;
  COMMUNITY_CUSTOMER_POSTS_ENABLED?: string | undefined;
  COMMUNITY_INTERACTIONS_ENABLED?: string | undefined;
  COMMUNITY_REVIEWS_ENABLED?: string | undefined;
  COMMUNITY_CUSTOMER_MEDIA_ENABLED?: string | undefined;
  COMMUNITY_PLATFORM_FEEDBACK_ENABLED?: string | undefined;
  NETWORK_BUSINESS_PUBLISHING_ENABLED?: string | undefined;
  /** BCOMM-04: show approved business posts to customers. Disabled unless exactly "true". Not set in wrangler.toml. */
  NETWORK_BUSINESS_DISTRIBUTION_ENABLED?: string | undefined;
  /** CP2-05: Community post pictures (upload, attach, moderator preview data, customer serving). Exact "true" only; default closed and intentionally absent from wrangler [vars]. */
  COMMUNITY_POST_IMAGES_ENABLED?: string | undefined;
  /** COMMUNITY-SCREEN-01B: the live Community Rules Checker (preview and recorded decisions). Exact "true" only; absent = closed. It never changes who may publish. */
  COMMUNITY_SCREENING_ENABLED?: string | undefined;
  /** COMMUNITY-SCREEN-01E: direct publication of eligible business posts. Exact "true" only; absent = closed and every post keeps waiting for a platform approver. Independent of every other control; intentionally absent from wrangler [vars]. */
  COMMUNITY_DIRECT_PUBLICATION_ENABLED?: string | undefined;
  /** BCOMM-03: optional posts-per-business-per-24h cap, a whole number 1..100 (default 5). */
  NETWORK_BUSINESS_DAILY_POST_CAP?: string | undefined;
  /** CONTROL-01: independent server operation gates; unset/malformed = disabled.
   * No values are allocated by deployment configuration. Never client-controlled. */
  COMMUNITY_MEMBERSHIP_JOIN_ENABLED?: string | undefined;
  COMMUNITY_MEMBERSHIP_REJOIN_ENABLED?: string | undefined;
  COMMUNITY_MEMBERSHIP_RESTORE_ENABLED?: string | undefined;
  COMMUNITY_MEMBERSHIP_CLEARANCE_ENABLED?: string | undefined;
  /** Pilot mode: absent/"false" = off; "true" or any other value = pilot eligibility required for activation (fails closed). */
  COMMUNITY_MEMBERSHIP_PILOT_REQUIRED?: string | undefined;
  /** BCOMM-02: smallest group a business may see in Community participation totals. Whole number >= 10; anything else = 10. */
  COMMUNITY_AGGREGATE_MIN_GROUP_SIZE?: string | undefined;
  /**
   * The customer password minimum length (owner decision CA-05, APPROVED 2026-11-16: 8). It is configuration, never a code
   * default: every customer flow that sets a password (email sign-up, recovery, password setup and change) reads this one value,
   * and a missing or non-integer value keeps those flows unavailable (503) instead of adopting a minimum. The staging
   * configuration templates pin "8"; staff and business-user password rules are separate and unchanged.
   */
  CUSTOMER_PASSWORD_MIN_LENGTH?: string;
  /**
   * Durable Object namespace bound to the CustomerEmailRateLimit class, used for recovery rate limits. NOT declared in
   * wrangler.toml and no namespace is created here (customer-auth/CUSTOMER_AUTH_S2_R2_READINESS.md); absent means every
   * recovery operation that needs a limiter is denied.
   */
  CUSTOMER_AUTH_RATE_LIMIT?: DurableObjectNamespace;
  /**
   * CUSTOMER-AUTH-S5-01 (email registration and login, OFF unless exactly "true"). Every one of these is supplied by the
   * environment; none has a default and none is created by the code (see customer-auth/customer-email-auth.config.ts).
   * Session lifetimes are the owner decision CA-02, the password minimum CA-05.
   */
  CUSTOMER_EMAIL_AUTH_ENABLED?: string;
  /** Existing phone-only account upgrade; OFF unless separately enabled in both API and Web Workers. */
  CUSTOMER_LEGACY_UPGRADE_ENABLED?: string;
  CUSTOMER_EMAIL_AUTH_HMAC_SECRET?: string;
  CUSTOMER_SESSION_SIGNING_SECRET?: string;
  CUSTOMER_SESSION_ACCESS_TTL_SECONDS?: string;
  CUSTOMER_SESSION_REFRESH_TTL_SECONDS?: string;
  CUSTOMER_SESSION_ABSOLUTE_TTL_SECONDS?: string;
  CUSTOMER_SESSION_IDLE_TTL_SECONDS?: string;
  CUSTOMER_STEP_UP_WINDOW_SECONDS?: string;
  /** Guards POST /loyalty/actions/lookup-customer (cashier phone lookup). Keyed by business and staff user so one
   * cashier cannot exhaust another's budget; deliberately small because every call probes the member list. */
  LOOKUP_RATE_LIMITER: RateLimit;
  /** Per-customer budget for every route behind customerAuthenticate (middleware/rate-limit.ts,
   * rateLimitByCustomer). Optional in the type so a missing binding falls back to PUBLIC_RATE_LIMITER keyed by
   * customer instead of crashing; wrangler.toml declares it for both environments. */
  CUSTOMER_API_RATE_LIMITER?: RateLimit;
}

const environmentSchema = z.enum(['development', 'staging', 'production']);

/**
 * Wrangler's `[secrets].required` already guarantees the JWT secrets exist by the
 * time a request reaches the Worker -- this only validates the one free-text value
 * ([vars] ENVIRONMENT) that Wrangler can't type-check on its own.
 */
export function parseEnvironment(value: string): Bindings['ENVIRONMENT'] {
  return environmentSchema.parse(value);
}
