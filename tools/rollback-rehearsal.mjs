#!/usr/bin/env node
/**
 * CCP-OD-15: rollback-evidence rehearsal for migrations 0110..0121 on DISPOSABLE LOCAL databases only.
 *   node tools/rollback-rehearsal.mjs postgres://user:pw@127.0.0.1:5432/postgres
 * Creates two scratch databases, applies the journal to 0109 in one and to 0121 in the other, runs the rollback evidence files
 * 0121 -> 0110 against the second, and requires the two schema-only dumps to be IDENTICAL. Refuses any non-local host.
 * It never touches a shared environment. Requires pg_dump on PATH (or PG_DUMP).
 */
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'apps/api/package.json'));
const { Client } = require('pg');
const admin = process.argv[2];
if (!admin) { console.error('usage: rollback-rehearsal.mjs <local admin connection url>'); process.exit(2); }
const u = new URL(admin);
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(u.hostname)) { console.error(`REFUSED: ${u.hostname} is not a local host`); process.exit(2); }

const journal = JSON.parse(readFileSync(join(root, 'apps/api/drizzle/meta/_journal.json'), 'utf8')).entries;
const dbUrl = (name) => { const x = new URL(admin); x.pathname = `/${name}`; return x.toString(); };
const suffix = `${process.pid}`;
const names = { base: `rbr_base_${suffix}`, full: `rbr_full_${suffix}` };

async function apply(name, maxTag) {
  const c = new Client({ connectionString: dbUrl(name) }); await c.connect();
  for (const { tag } of journal.filter((e) => e.tag.slice(0, 4) <= maxTag))
    for (const s of readFileSync(join(root, `apps/api/drizzle/${tag}.sql`), 'utf8').split('--> statement-breakpoint')) if (s.trim()) await c.query(s);
  await c.end();
}
const dump = (name) => execFileSync(process.env.PG_DUMP ?? 'pg_dump', ['--schema-only', '--no-owner', dbUrl(name)], { encoding: 'utf8' })
  .split('\n').filter((l) => !/^\\(un)?restrict/.test(l)).join('\n');

const a = new Client({ connectionString: admin }); await a.connect();
let ok = false;
try {
  for (const n of Object.values(names)) await a.query(`create database ${n}`);
  await apply(names.base, '0109'); await apply(names.full, '0121');
  const c = new Client({ connectionString: dbUrl(names.full) }); await c.connect();
  for (let n = 121; n >= 110; n--) {
    const f = join(root, `docs/architecture/builds/TENTASHIP/rollback/0${n}_rollback.sql`);
    if (!existsSync(f)) throw new Error(`missing rollback evidence 0${n}`);
    await c.query(readFileSync(f, 'utf8')); console.log(`rolled back 0${n}`);
  }
  await c.end();
  const same = dump(names.base) === dump(names.full);
  console.log(same ? 'SCHEMA IDENTICAL to the 0109 baseline after rolling back 0121..0110' : 'SCHEMA DIFFERS from the 0109 baseline');
  ok = same;
} finally {
  for (const n of Object.values(names)) await a.query(`drop database if exists ${n}`).catch(() => {});
  await a.end();
}
process.exit(ok ? 0 : 1);
