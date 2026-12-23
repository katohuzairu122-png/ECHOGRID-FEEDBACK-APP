import { createDb, type Database } from '../../db/client';
import type { Bindings } from '../../config/env';
import { isTcsaEnabled } from './tcsa.flag';
import { expireDue } from './tcsa-audience';

/**
 * TCSA-09F: marks active campaigns whose window has ended as `expired` (terminal). Runs on the existing 5-minute cron (no new trigger is registered).
 * A no-op unless TCSA_COMMERCIAL_ENABLED is exactly "true", so nothing touches the database while the feature is closed. Idempotent: a second run changes nothing.
 */
export async function sweepTcsaExpiry(env: Pick<Bindings, 'HYPERDRIVE' | 'TCSA_COMMERCIAL_ENABLED'>, now: Date = new Date()): Promise<number> {
  if (!isTcsaEnabled(env)) return 0;
  const { db, close } = await createDb(env.HYPERDRIVE);
  try { return await expireDue(db as Database, now); } finally { await close(); }
}
