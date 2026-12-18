#!/usr/bin/env node
/**
 * QUALITY-01 batch 4: manual, migrator-run retention purge for product-problem reports.
 *
 * A report carries its own `expires_at` (730 days after submission, Owner-confirmed). Only reports past that date AND no longer open are removed; an open
 * report is never purged, whatever its age. History rows go with the report by the foreign-key cascade (the history guard allows that delete only because
 * the report row is already gone).
 *
 * The application runtime role has no DELETE on these tables, so this needs a privileged connection. No scheduled caller, route or queue runs it: cadence
 * and any legal-hold rule are Owner decisions, so it is a manual reviewed step. DRY-RUN BY DEFAULT: it only counts. `--execute` is required to delete.
 *
 *   DATABASE_URL=... node scripts/quality-retention-purge.mjs [--execute] [--batch=200]
 *
 * It prints counts only, never report text or identities, and never prints the connection string.
 */
import pg from 'pg';
import { pathToFileURL } from 'node:url';

export const MAX_BATCH = 500;
/** Mirrors QUALITY_OPEN_STATUSES in shared-types; a test asserts parity. */
export const OPEN_STATUSES = ['SUBMITTED', 'TRIAGED', 'UNDER_REVIEW', 'IN_PROGRESS', 'REOPENED'];

function assertInputs(now, batch) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('A valid trusted timestamp is required');
  if (!Number.isSafeInteger(batch) || batch < 1 || batch > MAX_BATCH) throw new Error(`Retention batch size must be between 1 and ${MAX_BATCH}`);
}

/** Counts what a purge would remove (no change). `client` is a connected pg Client. */
export async function countExpired(client, now) {
  assertInputs(now, 1);
  const r = await client.query('SELECT count(*)::int AS n FROM quality_reports q WHERE q.expires_at <= $1 AND q.status <> ALL($2::text[]) AND NOT EXISTS (SELECT 1 FROM quality_report_handling h WHERE h.report_id = q.id AND (h.legal_hold OR h.retention_class = \'EVIDENCE\' OR (h.retention_class = \'EXTENDED\' AND q.expires_at + interval \'1095 days\' > $1)))', [now, OPEN_STATUSES]);
  return r.rows[0].n;
}

/** Deletes at most `batch` expired, non-open reports; returns how many were removed. Concurrent runs take distinct rows. */
export async function purgeExpired(client, now, batch) {
  assertInputs(now, batch);
  const r = await client.query(
    `WITH expired AS (
       SELECT q.id FROM quality_reports q
        WHERE q.expires_at <= $1 AND q.status <> ALL($2::text[])
          AND NOT EXISTS (SELECT 1 FROM quality_report_handling h WHERE h.report_id = q.id AND (h.legal_hold OR h.retention_class = 'EVIDENCE' OR (h.retention_class = 'EXTENDED' AND q.expires_at + interval '1095 days' > $1)))
        ORDER BY q.expires_at, q.id LIMIT $3 FOR UPDATE OF q SKIP LOCKED)
     DELETE FROM quality_reports q USING expired WHERE q.id = expired.id RETURNING q.id`,
    [now, OPEN_STATUSES, batch]);
  return r.rowCount ?? 0;
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) { console.error('DATABASE_URL is required.'); process.exit(2); }
  const execute = process.argv.includes('--execute');
  const arg = process.argv.find((a) => a.startsWith('--batch='));
  const batch = arg ? Number(arg.slice(8)) : 200;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const now = new Date();
    const eligible = await countExpired(client, now);
    console.log(`Eligible expired, non-open reports: ${eligible}`);
    if (!execute) { console.log('Dry run: nothing deleted. Re-run with --execute to delete.'); return; }
    let total = 0;
    for (;;) {
      const n = await purgeExpired(client, now, batch);
      total += n;
      if (n < batch) break;
    }
    console.log(`Deleted ${total} report(s) (their history removed with them).`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : 'Retention purge failed'); process.exit(1); });
}
