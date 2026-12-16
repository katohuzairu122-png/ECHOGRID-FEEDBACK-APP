import { createMiddleware } from 'hono/factory';
import type { Bindings } from '../config/env';
import { AppError } from '../lib/errors';

/**
 * TSH-D02: the control of the redesigned Tentaship Shuffle (non-prize business discovery). Independent of the retired prize-era TENTASHIP_SHUFFLE_ENABLED,
 * Badges, Drops and every Community control. Server-side only, disabled by default and FAIL-CLOSED: ONLY the exact string "true" enables it. Not declared in any
 * committed Worker config; the Owner activates it. The control never replaces authorization, consent or eligibility.
 */
export const TENTASHIP_SHUFFLE_DISCOVERY_CONTROL_KEY = 'TENTASHIP_SHUFFLE_DISCOVERY_ENABLED';
export const isShuffleDiscoveryEnabled = (env: { TENTASHIP_SHUFFLE_DISCOVERY_ENABLED?: string | undefined }): boolean => env.TENTASHIP_SHUFFLE_DISCOVERY_ENABLED === 'true';

/** Mounted FIRST on every discovery route: a generic 404 before authentication unless the control is exactly "true". */
export const shuffleDiscoveryGate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isShuffleDiscoveryEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
