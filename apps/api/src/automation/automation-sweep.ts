import { createDb } from '../db/client';
import type { Bindings } from '../config/env';
import { isAutomationEnabled } from './automation-flag';
import { AutomationService } from './automation.service';
import { syntheticExecutor } from './automation-runner';

/** The overlap re-read each sweep: a purchase is picked up even if one sweep is missed. Safe because event source ids are deterministic. */
export const SWEEP_LOOKBACK_MS = 30 * 60_000;

/**
 * CONT-14: the automation sweep run from the 5-minute cron. Does NOTHING unless AUTOMATION_ENABLED is exactly "true". It derives events from confirmed purchases, then
 * advances due runs with the SYNTHETIC executor only: no message, bonus or reward is ever actually delivered by this sweep.
 */
export async function sweepAutomation(env: Bindings, now: Date = new Date()): Promise<{ businesses: number; started: number; advanced: number } | null> {
  if (!isAutomationEnabled(env)) return null;
  const { db, close } = await createDb(env.HYPERDRIVE);
  try {
    const svc = new AutomationService(db);
    const ids = await svc.businessesWithEnabledWorkflows();
    let started = 0;
    for (const id of ids) started += (await svc.ingestPurchases(id, new Date(now.getTime() - SWEEP_LOOKBACK_MS), now, 500)).started;
    const advanced = await svc.runDue(now, syntheticExecutor, 100);
    return { businesses: ids.length, started, advanced };
  } finally { await close(); }
}
