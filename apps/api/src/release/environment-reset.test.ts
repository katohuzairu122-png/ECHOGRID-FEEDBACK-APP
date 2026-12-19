import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkGuards, closureSql, orderTables, parseArgs, q, restoreTriggerSql } from '../../scripts/environment-reset/plan.mjs';

/** MASTER-13: the safety rules of the governed environment reset (pure helpers; the transaction itself is rehearsed on a disposable database). */
const apply = (extra: string[] = []) => parseArgs(['--apply', '--target', 'staging', '--backup-ref', 'snap-weathered-wind-abc123', '--confirm', 'RESET STAGING neondb', ...extra]);

describe('environment reset guards', () => {
  it('a plan needs no backup and no confirmation but still needs a target and the kept account', () => {
    expect(checkGuards({ args: parseArgs(['--plan', '--target', 'staging']), keepEmail: 'a@b.test', databaseName: 'neondb' })).toBe('RESET STAGING neondb');
    expect(() => checkGuards({ args: parseArgs(['--plan']), keepEmail: 'a@b.test', databaseName: 'neondb' })).toThrow(/TARGET_REQUIRED/);
    expect(() => checkGuards({ args: parseArgs(['--plan', '--target', 'staging']), keepEmail: undefined, databaseName: 'neondb' })).toThrow(/KEEP_EMAIL_REQUIRED/);
  });
  it('apply is refused without a backup reference', () => {
    const noBackup = parseArgs(['--apply', '--target', 'staging', '--confirm', 'RESET STAGING neondb']);
    expect(() => checkGuards({ args: noBackup, keepEmail: 'a@b.test', databaseName: 'neondb' })).toThrow(/BACKUP_REFERENCE_REQUIRED/);
    for (const bad of ['', 'backup', 'snap-', 'SNAP-ABC-123', 'snap-a b']) {
      expect(() => checkGuards({ args: { ...apply(), backupRef: bad }, keepEmail: 'a@b.test', databaseName: 'neondb' })).toThrow(/BACKUP_REFERENCE_REQUIRED/);
    }
  });
  it('apply needs the exact typed phrase for this target and this database', () => {
    expect(checkGuards({ args: apply(), keepEmail: 'a@b.test', databaseName: 'neondb' })).toBe('RESET STAGING neondb');
    expect(() => checkGuards({ args: apply(), keepEmail: 'a@b.test', databaseName: 'otherdb' })).toThrow(/CONFIRMATION_MISMATCH/);
    expect(() => checkGuards({ args: { ...apply(), target: 'production' }, keepEmail: 'a@b.test', databaseName: 'neondb' })).toThrow(/CONFIRMATION_MISMATCH/);
  });
  it('refuses unknown arguments, unknown targets and unsafe database names', () => {
    expect(() => parseArgs(['--force'])).toThrow(/UNKNOWN_ARGUMENT/);
    expect(() => checkGuards({ args: { ...apply(), target: 'prod' }, keepEmail: 'a@b.test', databaseName: 'neondb' })).toThrow(/TARGET_REQUIRED/);
    expect(() => checkGuards({ args: apply(), keepEmail: 'a@b.test', databaseName: 'x; drop table users' })).toThrow(/DATABASE_NAME_INVALID/);
  });
});

describe('environment reset helpers', () => {
  it('orders children before parents and reports cycles separately', () => {
    const fks = [{ child: 'b', parent: 'a' }, { child: 'c', parent: 'b' }, { child: 'x', parent: 'y' }, { child: 'y', parent: 'x' }];
    const { ordered, cyclic } = orderTables(['a', 'b', 'c', 'x', 'y'], fks);
    expect(ordered.indexOf('c')).toBeLessThan(ordered.indexOf('b'));
    expect(ordered.indexOf('b')).toBeLessThan(ordered.indexOf('a'));
    expect(cyclic).toEqual(['x', 'y']);
  });
  it('quotes only safe identifiers (no SQL injection through a table or column name)', () => {
    expect(q('users')).toBe('"users"');
    expect(() => q('users; drop table x')).toThrow(/IDENT_INVALID/);
    expect(() => q('Users')).toThrow(/IDENT_INVALID/);
  });
  it('builds a closure statement that joins on every column of a composite key', () => {
    const sql = closureSql({ child: 'c', parent: 'p', cols: ['a', 'b'], pcols: ['x', 'y'] });
    expect(sql).toContain('p."x" = c."a" and p."y" = c."b"');
    expect(sql).toContain("d.tbl = 'p'");
  });
  it('restores every trigger state it can find and refuses an unknown one', () => {
    expect(restoreTriggerSql('t', 'trg', 'O')).toMatch(/enable trigger/);
    expect(restoreTriggerSql('t', 'trg', 'A')).toMatch(/enable always trigger/);
    expect(restoreTriggerSql('t', 'trg', 'R')).toMatch(/enable replica trigger/);
    expect(restoreTriggerSql('t', 'trg', 'D')).toMatch(/disable trigger/);
    expect(() => restoreTriggerSql('t', 'trg', 'Z')).toThrow(/TRIGGER_STATE_UNKNOWN/);
  });
  it('the retain manifest keeps the platform owner designation and never lists an account table', () => {
    const m = JSON.parse(readFileSync(path.join(__dirname, '../../scripts/environment-reset/retain-manifest.json'), 'utf8')) as { retain: string[] };
    expect(m.retain).toContain('platform_owner_designations');
    for (const t of ['users', 'customers', 'businesses']) expect(m.retain).not.toContain(t);
  });
});
