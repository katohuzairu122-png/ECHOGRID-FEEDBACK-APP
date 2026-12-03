#!/usr/bin/env node
/**
 * CCP-OD-17 prerequisite: READ-ONLY proof that STAGING_DATABASE_URL targets echo-grid-staging and that the runtime role can run the migrations.
 * Reads DATABASE_URL, checks the host against the staging endpoint allowlist, opens a READ ONLY transaction, prints only non-secret facts.
 * Exits non-zero (fail closed) on any mismatch. Never writes. Never prints the URL.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STAGING_HOSTS = Object.freeze(['ep-sparkling-hall-au6p04ch.c-10.us-east-1.aws.neon.tech', 'ep-sparkling-hall-au6p04ch-pooler.c-10.us-east-1.aws.neon.tech']);

export function checkHost(url) {
  let u; try { u = new URL(url); } catch { return { ok: false, reason: 'DATABASE_URL is not a valid URL' }; }
  if (!STAGING_HOSTS.includes(u.hostname)) return { ok: false, reason: 'host is not the echo-grid-staging endpoint allowlist' };
  if (u.pathname.replace(/^\//, '') !== 'neondb') return { ok: false, reason: 'database name is not neondb' };
  return { ok: true, host: u.hostname };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.env.DATABASE_URL ?? '';
  const h = checkHost(url);
  if (!h.ok) { console.error(`IDENTITY CHECK FAILED: ${h.reason}`); process.exit(1); }
  const require = createRequire(join(dirname(fileURLToPath(import.meta.url)), '../apps/api/package.json'));
  const { Client } = require('pg');
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: true } });
  await c.connect();
  try {
    await c.query('BEGIN READ ONLY');
    const q = async (sql) => (await c.query(sql)).rows[0];
    const f = await q(`select current_database() db, current_setting('server_version_num')::int ver, current_user usr,
      has_schema_privilege(current_user,'public','CREATE') can_create,
      has_schema_privilege(current_user,'drizzle','USAGE') drizzle_usage,
      (select count(*) from drizzle.__drizzle_migrations)::int ledger,
      (select count(*) from businesses)::int businesses`);
    await c.query('ROLLBACK');
    console.log(`host=${h.host} db=${f.db} pg=${f.ver} ledger_rows=${f.ledger} businesses=${f.businesses} can_create_in_public=${f.can_create} drizzle_schema_usage=${f.drizzle_usage}`);
    const problems = [];
    if (f.db !== 'neondb') problems.push('database is not neondb');
    if (f.ver < 180000 || f.ver >= 190000) problems.push('server is not PostgreSQL 18');
    if (!f.can_create) problems.push('role cannot CREATE in public (migrations would fail)');
    if (!f.drizzle_usage) problems.push('role cannot use the drizzle schema');
    if (f.businesses === 3) problems.push('business count matches the PRODUCTION fingerprint (3), refusing');
    if (problems.length) { console.error(`IDENTITY CHECK FAILED: ${problems.join('; ')}`); process.exit(1); }
    console.log('IDENTITY CHECK PASSED (read-only)');
  } finally { await c.end(); }
}
