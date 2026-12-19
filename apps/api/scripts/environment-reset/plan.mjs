/**
 * MASTER-13 environment reset: pure helpers (no I/O) so the safety rules are unit tested.
 * The reset removes every account except ONE named platform administrator, and everything derived from the removed accounts, from ONE
 * non-production-style database in ONE transaction, with a recorded backup and a typed confirmation. Schema, reference data and the
 * append-only triggers are never changed: triggers are switched off per affected table inside the transaction and restored to their exact
 * original state before it commits (verified, otherwise the whole transaction rolls back).
 */
export const BACKUP_REF = /^snap-[a-z0-9]+(?:-[a-z0-9]+){1,6}$/;
export const TARGETS = ['staging', 'production', 'local'];

export function parseArgs(argv) {
  const out = { mode: null, backupRef: null, confirm: null, target: null, keepReferencedAuthors: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--plan') out.mode = 'plan';
    else if (a === '--apply') out.mode = 'apply';
    else if (a === '--keep-referenced-authors') out.keepReferencedAuthors = true;
    else if (a === '--backup-ref') out.backupRef = argv[++i] ?? null;
    else if (a === '--confirm') out.confirm = argv[++i] ?? null;
    else if (a === '--target') out.target = argv[++i] ?? null;
    else throw new Error(`UNKNOWN_ARGUMENT:${a}`);
  }
  return out;
}

/** Throws a coded Error for the first violated safety rule; returns the confirmation phrase expected. */
export function checkGuards({ args, keepEmail, databaseName }) {
  if (args.mode !== 'plan' && args.mode !== 'apply') throw new Error('MODE_REQUIRED:--plan or --apply');
  if (!TARGETS.includes(args.target ?? '')) throw new Error('TARGET_REQUIRED:staging|production|local');
  if (!keepEmail || !/^[^@\s]+@[^@\s]+$/.test(keepEmail)) throw new Error('KEEP_EMAIL_REQUIRED');
  if (!databaseName || !/^[A-Za-z0-9_-]+$/.test(databaseName)) throw new Error('DATABASE_NAME_INVALID');
  const phrase = `RESET ${args.target.toUpperCase()} ${databaseName}`;
  if (args.mode === 'apply') {
    if (!args.backupRef || !BACKUP_REF.test(args.backupRef)) throw new Error('BACKUP_REFERENCE_REQUIRED:a Neon snapshot id (snap-...) taken before this run');
    if (args.confirm !== phrase) throw new Error(`CONFIRMATION_MISMATCH:type exactly "${phrase}"`);
  }
  return phrase;
}

const ident = (s) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`IDENT_INVALID:${s}`);
  return `"${s}"`;
};
export const q = ident;

/** Child-before-parent order over the tables to delete from; tables caught in a cycle are returned separately (deleted by retry). */
export function orderTables(tables, fks) {
  const set = new Set(tables);
  const blockers = new Map(tables.map((t) => [t, new Set()])); // t -> tables that must be deleted before t (its children)
  for (const fk of fks) {
    if (fk.child !== fk.parent && set.has(fk.child) && set.has(fk.parent)) blockers.get(fk.parent).add(fk.child);
  }
  const ordered = [];
  const left = new Set(tables);
  for (;;) {
    const ready = [...left].filter((t) => [...blockers.get(t)].every((c) => !left.has(c))).sort();
    if (ready.length === 0) break;
    for (const t of ready) { ordered.push(t); left.delete(t); }
  }
  return { ordered, cyclic: [...left].sort() };
}

/** SQL that inserts the child rows (by ctid) referencing rows already marked for deletion in the parent table. */
export function closureSql(fk) {
  const on = fk.cols.map((c, i) => `p.${q(fk.pcols[i])} = c.${q(c)}`).join(' and ');
  return `insert into _reset_del select '${fk.child}', c.ctid from public.${q(fk.child)} c where exists (select 1 from public.${q(fk.parent)} p join _reset_del d on d.tbl = '${fk.parent}' and d.row_id = p.ctid where ${on}) on conflict do nothing`;
}

export function restoreTriggerSql(table, name, state) {
  const t = `public.${q(table)}`;
  const n = `"${name.replace(/"/g, '""')}"`;
  if (state === 'O') return `alter table ${t} enable trigger ${n}`;
  if (state === 'A') return `alter table ${t} enable always trigger ${n}`;
  if (state === 'R') return `alter table ${t} enable replica trigger ${n}`;
  if (state === 'D') return `alter table ${t} disable trigger ${n}`;
  throw new Error(`TRIGGER_STATE_UNKNOWN:${state}`);
}
