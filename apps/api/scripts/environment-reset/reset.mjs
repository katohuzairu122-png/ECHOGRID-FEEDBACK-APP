/**
 * MASTER-13 governed environment reset. Run only by the migration authority (owner connection) in a controlled workflow or on a disposable local database.
 *
 *   DATABASE_URL=... RESET_KEEP_EMAIL=... node scripts/environment-reset/reset.mjs --plan  --target staging
 *   DATABASE_URL=... RESET_KEEP_EMAIL=... node scripts/environment-reset/reset.mjs --apply --target staging --backup-ref snap-... --confirm "RESET STAGING <database>"
 *
 * --plan is read-only (always rolled back) and prints what an apply would remove. --apply removes, in ONE transaction that rolls back on any error:
 * every customer, every user except the one named platform administrator, every business, and every row derived from them. Tables in
 * retain-manifest.json are never deleted from. Append-only triggers are switched off per affected table inside the transaction and restored
 * to their exact original state, verified, before commit. No schema change, no reference-data change. The keeper's email is read from the
 * environment and never printed. Output is counts and table names only.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { parseArgs, checkGuards, closureSql, orderTables, restoreTriggerSql, q } from './plan.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const retain = new Set(JSON.parse(readFileSync(join(here, 'retain-manifest.json'), 'utf8')).retain);
const fail = (code) => { console.error(`RESET REFUSED: ${code}`); process.exit(2); };

let args;
try { args = parseArgs(process.argv.slice(2)); } catch (e) { fail(e.message); }
const url = process.env.DATABASE_URL;
if (!url) fail('DATABASE_URL_REQUIRED');
const client = new pg.Client({ connectionString: url });
await client.connect();
const one = async (sql, v = []) => (await client.query(sql, v)).rows[0];
const all = async (sql, v = []) => (await client.query(sql, v)).rows;

let committed = false;
try {
  const databaseName = (await one('select current_database() n')).n;
  let phrase;
  try { phrase = checkGuards({ args, keepEmail: process.env.RESET_KEEP_EMAIL, databaseName }); } catch (e) { fail(e.message); }
  if (args.target === 'local') {
    const host = new URL(url).hostname;
    if (!['localhost', '127.0.0.1'].includes(host)) fail('LOCAL_TARGET_NEEDS_LOOPBACK_DATABASE');
  }

  await client.query('begin');
  await client.query("set local lock_timeout = '10s'");
  await client.query("set local statement_timeout = '120s'");

  const keeper = await all("select id from users where lower(email) = lower($1) and platform_role = 'admin' and status = 'active'", [process.env.RESET_KEEP_EMAIL]);
  if (keeper.length !== 1) throw new Error('KEEPER_NOT_FOUND_OR_NOT_ACTIVE_PLATFORM_ADMIN');
  const keeperId = keeper[0].id;

  const fks = (await all(`
    select c.conname, cl.relname child, pr.relname parent, c.confdeltype del,
           array(select a.attname::text from unnest(c.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n order by k.o) cols,
           array(select a.attname::text from unnest(c.confkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n order by k.o) pcols
    from pg_constraint c join pg_class cl on cl.oid = c.conrelid join pg_class pr on pr.oid = c.confrelid
    join pg_namespace ns on ns.oid = cl.relnamespace and ns.nspname = 'public'
    where c.contype = 'f'`)).map((r) => ({ ...r }));

  const constraintSnapshot = async () => (await all("select cl.relname || '|' || c.conname || '|' || pg_get_constraintdef(c.oid) d from pg_constraint c join pg_class cl on cl.oid = c.conrelid join pg_namespace ns on ns.oid = cl.relnamespace and ns.nspname = 'public' order by 1")).map((r) => r.d).join('\n');
  const constraintsBefore = await constraintSnapshot();
  await client.query('create temp table _reset_del (tbl text not null, row_id tid not null, primary key (tbl, row_id)) on commit drop');
  // Authors/approvers of retained governed artifacts: with --keep-referenced-authors they stay (deactivated) so history is never rewritten.
  const retainedUserFks = fks.filter((f) => f.parent === 'users' && f.del !== 'n' && retain.has(f.child) && f.cols.length === 1 && f.pcols[0] === 'id');
  const authorIds = new Set();
  for (const fk of retainedUserFks) for (const r of await all(`select distinct ${q(fk.cols[0])} id from public.${q(fk.child)} where ${q(fk.cols[0])} is not null`)) if (r.id !== keeperId) authorIds.add(r.id);
  const ownerRefs = (await all('select user_id from public.platform_owner_designations')).filter((r) => r.user_id !== keeperId);
  const keptAuthors = args.keepReferencedAuthors ? [...authorIds].filter((id) => !ownerRefs.some((o) => o.user_id === id)) : [];
  await client.query("insert into _reset_del select 'users', ctid from public.users where id <> $1 and not (id = any($2::uuid[]))", [keeperId, keptAuthors]);
  await client.query("insert into _reset_del select 'customers', ctid from public.customers");
  await client.query("insert into _reset_del select 'businesses', ctid from public.businesses");

  // Closure: every row that references a row marked for deletion (restrict/no-action/cascade), except in retained tables.
  const deleting = fks.filter((f) => f.del !== 'n' && !retain.has(f.child));
  for (let pass = 0; pass < 60; pass += 1) {
    let added = 0;
    for (const fk of deleting) added += (await client.query(closureSql(fk))).rowCount;
    if (added === 0) break;
    if (pass === 59) throw new Error('CLOSURE_DID_NOT_CONVERGE');
  }

  // Retained tables that still point at a removed row (must be none after the kept authors are excluded).
  const retainedRefs = [];
  for (const fk of fks.filter((f) => f.del !== 'n' && retain.has(f.child))) {
    const n = (await one(`select count(*)::int n from public.${q(fk.child)} c where exists (select 1 from public.${q(fk.parent)} p join _reset_del d on d.tbl = '${fk.parent}' and d.row_id = p.ctid where ${fk.cols.map((c, i) => `p.${q(fk.pcols[i])} = c.${q(c)}`).join(' and ')})`)).n;
    if (n > 0) retainedRefs.push({ table: fk.child, column: fk.cols.join(','), parent: fk.parent, rows: n });
  }
  const blockers = [];
  if (retainedRefs.length > 0) {
    blockers.push(`RETAINED_TABLE_REFERENCES_REMOVED_ACCOUNTS:${retainedRefs.map((r) => `${r.table}.${r.column}=${r.rows}`).join(',')}${args.keepReferencedAuthors ? '' : ' (re-run with --keep-referenced-authors to keep those authors as DEACTIVATED users; history is never rewritten)'}`);
  }

  const counts = Object.fromEntries((await all('select tbl, count(*)::int n from _reset_del group by tbl order by tbl')).map((r) => [r.tbl, r.n]));
  const tablesToDelete = Object.keys(counts);
  const nullFks = fks.filter((f) => f.del === 'n' && f.parent !== f.child || (f.del === 'n' && f.parent === f.child));
  const touched = new Set([...tablesToDelete, ...nullFks.map((f) => f.child)]);

  const summary = { mode: args.mode, target: args.target, database: databaseName, backupRef: args.backupRef, removedByTable: counts, keptDeactivatedAuthors: keptAuthors.length, retainedReferencing: retainedRefs, blockers, keepReferencedAuthors: args.keepReferencedAuthors };

  if (args.mode === 'plan') {
    await client.query('rollback');
    console.log(JSON.stringify({ ...summary, note: 'PLAN ONLY: nothing was changed' }, null, 2));
    process.exitCode = 0;
  } else {
    if (blockers.length > 0) throw new Error(blockers.join(' | '));
    // Remember every non-internal trigger state of the touched tables, switch user triggers off for them, and restore after.
    const touchedList = [...touched];
    const saved = await all(`select c.relname tbl, t.tgname name, t.tgenabled state from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public' where not t.tgisinternal and c.relname = any($1)`, [touchedList]);
    for (const t of touchedList) await client.query(`alter table public.${q(t)} disable trigger user`);

    // Rows are deleted by their recorded ctid, so no row may be updated before deletion (an update moves the tuple). ON DELETE SET NULL is performed by the
    // foreign keys themselves while the user triggers of the affected tables are off.
    const { ordered, cyclic } = orderTables(tablesToDelete, fks.filter((f) => f.del !== 'n'));
    const del = (t) => `delete from public.${q(t)} x using _reset_del d where d.tbl = '${t}' and d.row_id = x.ctid`;
    for (const t of ordered) await client.query(del(t));
    if (cyclic.length > 0) {
      // Tables that reference each other in a cycle cannot be emptied one table at a time. Their mutual foreign keys are dropped inside this transaction,
      // the rows are deleted, and every key is re-created from its exact original definition; the full definition list is compared before commit.
      const cyc = new Set(cyclic);
      const cycFks = await all(`select c.conname, cl.relname tbl, pg_get_constraintdef(c.oid) def from pg_constraint c join pg_class cl on cl.oid = c.conrelid join pg_class pr on pr.oid = c.confrelid join pg_namespace ns on ns.oid = cl.relnamespace and ns.nspname = 'public' where c.contype = 'f' and cl.relname = any($1) and pr.relname = any($1)`, [cyclic]);
      for (const f of cycFks) await client.query(`alter table public.${q(f.tbl)} drop constraint ${q(f.conname)}`);
      for (const t of cyclic) await client.query(del(t));
      for (const f of cycFks) await client.query(`alter table public.${q(f.tbl)} add constraint ${q(f.conname)} ${f.def}`);
      void cyc;
    }

    if (keptAuthors.length > 0) {
      await client.query("update public.users set status = 'deactivated' where id = any($1::uuid[])", [keptAuthors]);
      await client.query('delete from public.refresh_tokens where user_id = any($1::uuid[])', [keptAuthors]);
    }
    for (const s of saved) await client.query(restoreTriggerSql(s.tbl, s.name, s.state));
    const after = await all(`select c.relname tbl, t.tgname name, t.tgenabled state from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public' where not t.tgisinternal and c.relname = any($1)`, [touchedList]);
    const key = (r) => `${r.tbl}|${r.name}|${r.state}`;
    if ([...saved.map(key)].sort().join('\n') !== [...after.map(key)].sort().join('\n')) throw new Error('TRIGGER_STATE_NOT_RESTORED');

    if ((await constraintSnapshot()) !== constraintsBefore) throw new Error('CONSTRAINT_DEFINITIONS_CHANGED');
    const left = await one("select (select count(*)::int from users) users, (select count(*)::int from customers) customers, (select count(*)::int from businesses) businesses");
    if (left.users !== 1 + keptAuthors.length || left.customers !== 0 || left.businesses !== 0) throw new Error(`POST_CHECK_FAILED:${JSON.stringify(left)}`);
    const remainingKeeper = await one("select count(*)::int n from users where id = $1 and platform_role = 'admin' and status = 'active'", [keeperId]);
    if (remainingKeeper.n !== 1) throw new Error('KEEPER_NOT_PRESERVED');

    await client.query(
      "insert into audit_log (actor_user_id, action, entity_type, metadata) values ($1, 'platform.environment_reset', 'environment', $2::jsonb)",
      [keeperId, JSON.stringify({ target: args.target, backupRef: args.backupRef, removedByTable: counts, keptDeactivatedAuthors: keptAuthors.length, phrase })],
    );
    await client.query('commit');
    committed = true;
    console.log(JSON.stringify({ ...summary, remaining: left, note: 'APPLIED: committed; append-only triggers restored and verified' }, null, 2));
  }
} catch (e) {
  if (!committed) await client.query('rollback').catch(() => undefined);
  console.error(`RESET FAILED (rolled back, nothing changed): ${String(e.message).slice(0, 400)}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
