/**
 * Shared types and Zod schemas consumed by both the API (apps/api) and the
 * web app (apps/web). Deliberately does NOT mirror the database schema
 * (apps/api/src/db/schema) -- DB shape is an internal detail of the API
 * service and the two are allowed to diverge. Populated starting with
 * Branch Management's backend (that module's Block 1, 2026-07-08). Earlier
 * request shapes (auth) predate this package being populated and stayed
 * local to apps/api/src/auth/auth.dto.ts -- new features should land their
 * shared request/response contracts here instead.
 */
export * from './common';
export * from './business-community';
export * from './slug';
export * from './i18n';
export * from './profile';
export * from './identity-links';
export * from './branches';
export * from './business-categories';
export * from './businesses';
export * from './qr-codes';
export * from './qr-scans';
export * from './feedback';
export * from './feedback-forms';
export * from './feedback-classification';
export * from './customer-auth';
export * from './customer-relationships';
export * from './loyalty';
export * from './analytics';
export * from './notifications';
export * from './platform';
export * from './users';
export * from './billing';
export * from './messaging';
export * from './visits';
export * from './fraud-signals';

export * from './surveys';
export * from './survey-formats';

export * from './community-points';
export * from './orphan-settlement';

export * from './partner-credits';

export * from './network-drafts';

export * from './network-feed';
export * from './network-categories';
export * from './loyalty-money';
export * from './phone-numbers';
export * from './loyalty-programs';
export * from './loyalty-engines';
export * from './starter-loyalty';
export * from './loyalty-families';
export * from './loyalty-programme-card';
export * from './business-verification';
export * from './card-starter-looks';

export * from './customer-reward-wallet';
export * from './community-screening';
export * from './official-content';
export * from './community-publication';
export * from './community-moderation';
export * from './redemption-schedule';
export * from './quality-report';
export * from './translation-governance';
export * from './guidance';
export * from './platform-segments';
export * from './platform-announcements';
export * from './business-segments';
export * from './customer-notification-categories';
export * from './loyalty-transitions';
export * from './loyalty-family-runtime';
