import { Client } from 'pg';
import { buildDb } from '../src/db/client';
import { CommunityPointLiabilityService } from '../src/community/community-point-liability.service';

/**
 * HFR-12G: prints the aggregate Community Point liability reconciliation as JSON. READ ONLY: the session is opened READ ONLY, nothing is written, and the
 * output carries no customer identifier. Usage: DATABASE_URL=... tsx scripts/community-point-liability-report.ts
 */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const report = await new CommunityPointLiabilityService(buildDb(client)).report();
    await client.query('ROLLBACK');
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } finally {
    await client.end();
  }
}
main().catch((e) => { process.stderr.write(`${e instanceof Error ? e.message : 'failed'}\n`); process.exit(1); });
