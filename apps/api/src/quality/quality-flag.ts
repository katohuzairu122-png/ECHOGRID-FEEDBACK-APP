import { createMiddleware } from 'hono/factory';
import type { Bindings } from '../config/env';
import { AppError } from '../lib/errors';

/**
 * QUALITY-01: the control of the platform "Report an issue" feature. Server-side, disabled by default and FAIL-CLOSED: ONLY the exact string "true" enables it.
 * Not declared in any committed Worker config; the Owner activates it. The control never replaces authentication, validation or the rate limits.
 */
export const QUALITY_REPORTS_CONTROL_KEY = 'QUALITY_REPORTS_ENABLED';
export const isQualityReportsEnabled = (env: { QUALITY_REPORTS_ENABLED?: string | undefined }): boolean => env.QUALITY_REPORTS_ENABLED === 'true';

/** Mounted FIRST on every quality route: a generic 404 before authentication unless the control is exactly "true". */
export const qualityReportsGate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isQualityReportsEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
