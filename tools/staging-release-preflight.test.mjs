import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertLocalTarget, reconcile } from './staging-release-preflight.mjs';

function fixture(entries, { sql = true, rollback = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'od06-'));
  mkdirSync(join(root, 'apps/api/drizzle/meta'), { recursive: true });
  mkdirSync(join(root, 'docs/architecture/builds/TENTASHIP/rollback'), { recursive: true });
  writeFileSync(join(root, 'apps/api/drizzle/meta/_journal.json'), JSON.stringify({ entries }));
  for (const e of entries) {
    if (sql) writeFileSync(join(root, `apps/api/drizzle/${e.tag}.sql`), 'select 1;');
    if (rollback) writeFileSync(join(root, `docs/architecture/builds/TENTASHIP/rollback/${e.tag.slice(0, 4)}_rollback.sql`), 'select 1;');
  }
  return root;
}
const ent = (n) => ({ idx: n, tag: `${String(n).padStart(4, '0')}_x${n}` });
const run = (fn) => { const root = fixture(...fn()); try { return reconcile(root); } finally { rmSync(root, { recursive: true, force: true }); } };

test('the real repository journal reconciles with rollback evidence for 0110 onward', () => {
  const r = reconcile();
  assert.deepEqual(r.problems, []);
  assert.equal(r.ok, true);
  // Known, reported gap: 0110..0121 have no rollback evidence file. No NEW gap may appear.
  for (const t of r.rollbackGaps) { const n = Number.parseInt(t.slice(0, 4), 10); assert.ok(n >= 110 && n <= 121, `unexpected rollback gap ${t}`); }
  assert.ok(r.count >= 133);
  assert.equal(r.staged[0].slice(0, 4), '0110');
});
test('a clean synthetic journal reconciles', () => {
  const r = run(() => [Array.from({ length: 112 }, (_, i) => ent(i))]);
  assert.equal(r.ok, true);
  assert.equal(r.head.slice(0, 4), '0111');
});
test('fails on a missing migration file, a gap, a duplicate tag and missing rollback evidence', () => {
  assert.match(run(() => [[ent(0), ent(1)], { sql: false }]).problems[0], /missing migration file/);
  assert.ok(run(() => [[ent(0), ent(2)]]).problems.some((p) => /does not match position|idx/.test(p)));
  assert.ok(run(() => [[ent(0), { idx: 1, tag: '0000_x0' }]]).problems.some((p) => /duplicate tag/.test(p)));
  const gap = run(() => [Array.from({ length: 112 }, (_, i) => ent(i)), { rollback: false }]);
  assert.deepEqual(gap.rollbackGaps.map((t) => t.slice(0, 4)), ['0110', '0111']);
  assert.equal(gap.ok, true); // a gap is reported, not hidden and not a journal fault
});
test('an unreadable journal fails closed', () => {
  const root = mkdtempSync(join(tmpdir(), 'od06-'));
  try { assert.equal(reconcile(root).ok, false); } finally { rmSync(root, { recursive: true, force: true }); }
});
test('a rehearsal target must be local: shared hosts are refused', () => {
  assert.doesNotThrow(() => assertLocalTarget('postgres://u:p@127.0.0.1:5432/postgres'));
  assert.doesNotThrow(() => assertLocalTarget('postgres://u:p@localhost/postgres'));
  for (const bad of ['postgres://u:p@ep-cool-123.neon.tech/db', 'postgres://u:p@10.0.0.5/db', 'not a url', 'postgres://u:p@localhost.evil.com/db']) assert.throws(() => assertLocalTarget(bad));
});
