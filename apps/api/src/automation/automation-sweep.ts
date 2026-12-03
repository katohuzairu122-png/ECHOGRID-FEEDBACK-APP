import { createDb } from '../db/client';
import type { Bindings } from '../config/env';
import { isAutomationEnabled } from './automation-flag';
import { AutomationService } from './automation.service';
import { syntheticExecutor } from './automation-runner';
import { ingestPurchasesDurable } from './automation-ingest';

export interface SweepSummary { businesses: number; started: number; purchases: number; backlogBusinesses: number; failed: number; stalled: string[]; advanced: number }

/**
 * The automation sweep run from the 5-minute cron. Does NOTHING unless AUTOMATION_ENABLED is exactly "true". CCP-FINAL-01: events are derived by the durable,
 * cursor-based ingest (a checkpoint per business, bounded batches, leases, retry backoff), so a backlog is drained over successive sweeps and never skipped. Due runs are
 * then advanced with the SYNTHETIC executor only: no message, bonus or reward is ever actually delivered by this sweep. A business that keeps failing is reported by
 * throwing after every business was attempted, which the cron wrapper turns into an alert; the failing cursor is never advanced.
 */
export async function sweepAutomation(env: Bindings, now: Date = new Date(), workerId: string = `sweep-${now.getTime()}-${crypto.randomUUID().slice(0, 8)}`): Promise<SweepSummary | null> {
  if (!isAutomationEnabled(env)) return null;
  const { db, close } = await createDb(env.HYPERDRIVE);
  try {
    const svc = new AutomationService(db);
    const ids = await svc.businessesWithEnabledWorkflows();
    const s: SweepSummary = { businesses: ids.length, started: 0, purchases: 0, backlogBusinesses: 0, failed: 0, stalled: [], advanced: 0 };
    for (const id of ids) {
      const r = await ingestPurchasesDurable(db, svc, id, workerId, now);
      s.started += r.started; s.purchases += r.purchases;
      if (r.backlogRemains) s.backlogBusinesses += 1;
      if (r.outcome === 'failed') { s.failed += 1; if (r.stalled) s.stalled.push(id); }
    }
    s.advanced = await svc.runDue(now, syntheticExecutor, 100);
    if (s.stalled.length > 0) throw new Error(`automation ingest stalled for ${s.stalled.length} business(es)`);
    return s;
  } finally { await close(); }
}
