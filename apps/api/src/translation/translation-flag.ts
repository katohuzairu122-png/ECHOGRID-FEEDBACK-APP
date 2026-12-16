import { createMiddleware } from 'hono/factory';
import type { Bindings } from '../config/env';
import { AppError } from '../lib/errors';

/**
 * I18N-GOV-02C and 02E/02F: two independent, server-side, FAIL-CLOSED controls (only the exact string "true" enables). Neither is declared in any committed Worker config;
 * the Owner activates them. The notice control additionally waits for the Owner's approval of the notice wording. A control never replaces authentication or validation.
 */
export const TRANSLATION_NOTICE_CONTROL_KEY = 'TRANSLATION_NOTICE_ENABLED';
export const TRANSLATION_GOVERNANCE_CONTROL_KEY = 'TRANSLATION_GOVERNANCE_ENABLED';
export const isTranslationNoticeEnabled = (env: { TRANSLATION_NOTICE_ENABLED?: string | undefined }): boolean => env.TRANSLATION_NOTICE_ENABLED === 'true';
export const isTranslationGovernanceEnabled = (env: { TRANSLATION_GOVERNANCE_ENABLED?: string | undefined }): boolean => env.TRANSLATION_GOVERNANCE_ENABLED === 'true';

/** Mounted FIRST on every route of its feature: a generic 404 before authentication unless the control is exactly "true". */
export const translationNoticeGate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isTranslationNoticeEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
export const translationGovernanceGate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isTranslationGovernanceEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
