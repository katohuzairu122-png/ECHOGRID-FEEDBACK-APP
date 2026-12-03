/**
 * CONT-21 — create, migrate or drop a DISPOSABLE local sandbox database (CCP-D14).
 *
 *   ADMIN_URL=postgres://user:pw@localhost:5432/postgres tsx scripts/sandbox/disposable-db.ts create sandbox_run1
 *   ADMIN_URL=...                                         tsx scripts/sandbox/disposable-db.ts drop   sandbox_run1
 *
 * The admin connection and the target are both checked by the pure guard: loopback host only, database name `sandbox_`-prefixed. It never touches a shared
 * database, never prints a password, and `create` applies every drizzle migration in journal order to the NEW database only.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { SANDBOX_DB_PREFIX, SandboxDatabaseRefusal, assertDisposableDatabaseUrl } from '../../src/sandbox/sandbox-database';

const here = dirname(fileURLToPath(import.meta.url));
const drizzleDir = join(here, '..', '..', 'drizzle');

function withDatabase(adminUrl: string, database: string): string {
  const u = new URL(adminUrl);
  u.pathname = `/${database}`;
  return u.toString();
}

async function main(): Promise<void> {
  const [cmd, name] = process.argv.slice(2);
  const adminUrl = process.env.ADMIN_URL ?? '';
  if ((cmd !== 'create' && cmd !== 'drop') || !name) throw new Error('usage: disposable-db.ts <create|drop> <sandbox_name>   (ADMIN_URL env required)');
  // The admin URL only has to be a LOCAL postgres; the database we create/drop must be sandbox_-prefixed.
  assertDisposableDatabaseUrl(withDatabase(adminUrl, `${SANDBOX_DB_PREFIX}admin`));
  const target = assertDisposableDatabaseUrl(withDatabase(adminUrl, name));
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    // target.database passed the ^sandbox_[a-z0-9_]{1,50}$ check, so quoting it as an identifier is safe.
    if (cmd === 'drop') {
      await admin.query(`DROP DATABASE IF EXISTS "${target.database}" WITH (FORCE)`);
      process.stdout.write(`dropped ${target.database}` + "\n");
      return;
    }
    await admin.query(`CREATE DATABASE "${target.database}"`);
    const db = new pg.Client({ connectionString: withDatabase(adminUrl, target.database) });
    await db.connect();
    try {
      const journal = JSON.parse(readFileSync(join(drizzleDir, 'meta', '_journal.json'), 'utf8')) as { entries: { tag: string }[] };
      for (const { tag } of journal.entries) {
        const sql = readFileSync(join(drizzleDir, `${tag}.sql`), 'utf8');
        for (const stmt of sql.split('--> statement-breakpoint')) if (stmt.trim()) await db.query(stmt);
      }
      process.stdout.write(`created ${target.database} with ${journal.entries.length} migrations applied` + "\n");
    } finally { await db.end(); }
  } finally { await admin.end(); }
}

main().catch((e: unknown) => {
  console.error(e instanceof SandboxDatabaseRefusal ? `REFUSED (${e.reason}): ${e.message}` : `FAILED: ${(e as Error).message}`);
  process.exit(1);
});
