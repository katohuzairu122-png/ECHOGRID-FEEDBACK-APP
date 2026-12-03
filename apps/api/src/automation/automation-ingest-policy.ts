/**
 * CCP-FINAL-01: pure policy for durable automation ingest (no clock, I/O or randomness; times are passed in).
 *  - retry backoff doubles from one minute and is capped, so a failing business is retried but never hammered;
 *  - a business that keeps failing is reported as stalled (monitoring evidence) but its cursor is NEVER skipped past a failing event: nothing is silently lost.
 */
export const INGEST_DEFAULTS = {
  batchSize: 200,
  maxBatchesPerSweep: 5,
  leaseMs: 120_000,
  /** Rows younger than this are left for the next sweep, so a purchase committed slightly out of order is never passed by the cursor. */
  settleMs: 60_000,
  stalledAfterFailures: 5,
} as const;

const MAX_BACKOFF_MS = 60 * 60_000;

export function ingestBackoffMs(consecutiveFailures: number): number {
  if (!Number.isInteger(consecutiveFailures) || consecutiveFailures < 1) return 0;
  return Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** Math.min(consecutiveFailures - 1, 20));
}

export function isStalled(consecutiveFailures: number): boolean {
  return consecutiveFailures >= INGEST_DEFAULTS.stalledAfterFailures;
}

/** Bounded, single-line error summary safe to persist (no stack, no multi-line text, at most 300 characters). */
export function summariseIngestError(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return raw.replace(/\s+/g, ' ').slice(0, 300);
}

/** True when `(createdAt, id)` is strictly after the cursor in the (created_at, id) order. A missing cursor means "from the beginning". */
export function isAfterCursor(cursor: { createdAt: Date; id: string } | null, row: { createdAt: Date; id: string }): boolean {
  if (!cursor) return true;
  const a = row.createdAt.getTime();
  const b = cursor.createdAt.getTime();
  return a > b || (a === b && row.id > cursor.id);
}
