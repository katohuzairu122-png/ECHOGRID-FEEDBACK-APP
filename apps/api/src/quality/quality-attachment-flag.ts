import { createMiddleware } from 'hono/factory';
import type { Bindings } from '../config/env';
import { AppError } from '../lib/errors';

/**
 * MASTER-05: control of report screenshot attachments. Server-side, disabled by default and FAIL-CLOSED: ONLY the exact string "true" enables it. It also needs the
 * private EVIDENCE_BUCKET binding; the malware scanner is separate and, when absent, leaves every attachment unserved (SCAN_UNAVAILABLE). Independent of
 * QUALITY_REPORTS_ENABLED, which must also be "true" for the routes it is mounted under.
 */
export const QUALITY_ATTACHMENTS_CONTROL_KEY = 'QUALITY_ATTACHMENTS_ENABLED';
export const isQualityAttachmentsEnabled = (env: { QUALITY_ATTACHMENTS_ENABLED?: string | undefined }): boolean => env.QUALITY_ATTACHMENTS_ENABLED === 'true';
export const qualityAttachmentsGate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isQualityAttachmentsEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
