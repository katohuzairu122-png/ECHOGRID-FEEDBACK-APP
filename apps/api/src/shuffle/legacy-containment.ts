import { createMiddleware } from 'hono/factory';
import type { Bindings } from '../config/env';
import { AppError } from '../lib/errors';

/**
 * TSH-D03 / R01: the prize-era Shuffle (campaigns with entries, invitations, winner selection, allocation to Drops and prize notifications) is RETIRED.
 * The historical tables and records are preserved and stay readable (GET), but every state-changing prize-era operation is refused regardless of the
 * TENTASHIP_SHUFFLE_ENABLED control, which is already "true" in the committed staging and production configuration (OD-38). The redesigned Tentaship Shuffle
 * (business discovery) never uses these routes, tables or services and has its own control.
 *
 * The only way to lift the refusal is the test-only function below, and it refuses to run outside the test runner: there is no environment switch, header or
 * database setting that re-opens prize execution.
 */
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
let retired = true;

export const isPrizeExecutionRetired = (): boolean => retired;

/** Test runner only: lets the historical integration suites keep exercising the retired services. Throws anywhere else. */
export function allowRetiredPrizeExecutionForHistoricalTests(): void {
  if (typeof process === 'undefined' || process.env?.VITEST !== 'true') throw new Error('Prize-era Shuffle execution cannot be re-enabled outside the test runner.');
  retired = false;
}

/** Mounted on every legacy prize-era route group after its gate: reads stay available, every state change answers 409 SHUFFLE_PRIZE_RETIRED. */
export const retiredPrizeExecution = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (retired && !SAFE.has(c.req.method)) throw new AppError('This operation belongs to the retired prize-based Shuffle and is no longer available.', 409, 'SHUFFLE_PRIZE_RETIRED');
  await next();
});
