#!/usr/bin/env node
/**
 * CCP-OD-06: staging release PREPARATION for migrations 0110..head. Read-only against the repository; the optional rehearsal touches ONLY a disposable database
 * on this machine. It never connects to a shared database, never deploys, and refuses any rehearsal target that is not localhost.
 *
 *   node tools/staging-release-preflight.mjs                      # journal + rollback-evidence reconciliation (offline)
 *   node tools/staging-release-preflight.mjs --rehearse <ADMIN_URL>   # also apply every migration to a throwaway local database, check it, then drop it
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const FIRST_STAGING_MIGRATION = 110;
const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..');

export function reconcile(rootDir = root) {
  const problems = [];
  const rollbackGaps = [];
  const drizzle = join(rootDir, 'apps/api/drizzle');
  const rollbackDir = join(rootDir, 'docs/architecture/builds/TENTASHIP/rollback');
  let journal;
  try { journal = JSON.parse(readFileSync(join(drizzle, 'meta/_journal.json'), 'utf8')); } catch { return { ok: false, head: null, count: 0, rollbackGaps, problems: ['journal unreadable'] }; }
  const entries = journal.entries ?? [];
  const tags = new Set();
  entries.forEach((e, i) => {
    if (e.idx !== i) problems.push(`journal idx ${e.idx} at position ${i}`);
    if (tags.has(e.tag)) problems.push(`duplicate tag ${e.tag}`);
    tags.add(e.tag);
    if (!existsSync(join(drizzle, `${e.tag}.sql`))) problems.push(`missing migration file ${e.tag}.sql`);
    const n = Number.parseInt(e.tag.slice(0, 4), 10);
    if (n !== i) problems.push(`tag number ${e.tag} does not match position ${i}`);
    if (n >= FIRST_STAGING_MIGRATION && !existsSync(join(rollbackDir, `${e.tag.slice(0, 4)}_rollback.sql`))) rollbackGaps.push(e.tag);
  });
  const head = entries.length ? entries[entries.length - 1].tag : null;
  return { ok: problems.length === 0, rollbackGaps, head, count: entries.length, staged: entries.filter((e) => Number.parseInt(e.tag.slice(0, 4), 10) >= FIRST_STAGING_MIGRATION).map((e) => e.tag), problems };
}

export function assertLocalTarget(url) {
  let u;
  try { u = new URL(url); } catch { throw new Error('rehearsal target is not a valid URL'); }
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname)) throw new Error(`refusing rehearsal on non-local host ${u.hostname}: a shared database is never touched here`);
  return u;
}

export async function rehearse(adminUrl, rootDir = root) {
  const u = assertLocalTarget(adminUrl);
  const { default: pg } = await import(pathToFileURL(join(rootDir, 'apps/api/node_modules/pg/lib/index.js')).href);
  const name = `staging_rehearsal_${Date.now()}_${process.pid}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  const out = { database: name, applied: 0, tables: 0, ok: false, error: null };
  try {
    await admin.query(`create database ${name}`);
    const target = new URL(u.href); target.pathname = `/${name}`;
    const c = new pg.Client({ connectionString: target.href });
    await c.connect();
    try {
      const j = JSON.parse(readFileSync(join(rootDir, 'apps/api/drizzle/meta/_journal.json'), 'utf8'));
      for (const { tag } of j.entries) {
        for (const s of readFileSync(join(rootDir, `apps/api/drizzle/${tag}.sql`), 'utf8').split('--> statement-breakpoint')) if (s.trim()) await c.query(s);
        out.applied += 1;
      }
      out.tables = Number((await c.query("select count(*)::int n from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")).rows[0].n);
      out.ok = out.applied === j.entries.length && out.tables > 0;
    } finally { await c.end(); }
  } catch (e) { out.error = String(e.message ?? e); }
  finally {
    await admin.query(`drop database if exists ${name} with (force)`).catch(() => undefined);
    await admin.end();
  }
  return out;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const r = reconcile();
  console.log(`journal head ${r.head}; ${r.count} migrations; staged range ${r.staged?.[0] ?? 'n/a'}..${r.head}; ${r.ok ? 'RECONCILED' : 'NOT RECONCILED'}`);
  for (const p of r.problems) console.log(`PROBLEM: ${p}`);
  if (r.rollbackGaps.length) console.log(`ROLLBACK EVIDENCE GAP (${r.rollbackGaps.length}): ${r.rollbackGaps.map((t) => t.slice(0, 4)).join(', ')}. Recovery for these relies on the restore point; author the evidence or have the Owner accept snapshot-only recovery before a staging apply.`);
  let ok = r.ok;
  const i = process.argv.indexOf('--rehearse');
  if (i > 0) {
    const reh = await rehearse(process.argv[i + 1] ?? '').catch((e) => ({ ok: false, error: String(e.message ?? e) }));
    console.log(`rehearsal: ${reh.ok ? 'PASS' : 'FAIL'} ${JSON.stringify(reh)}`);
    ok = ok && reh.ok;
  }
  console.log('NOTHING WAS MIGRATED OR DEPLOYED. Shared-database migration needs a separate environment-named Owner instruction; production is not authorised.');
  process.exit(ok ? 0 : 1);
}
