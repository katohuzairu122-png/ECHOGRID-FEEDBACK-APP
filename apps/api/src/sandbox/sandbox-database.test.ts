import { describe, expect, it } from 'vitest';
import { SandboxDatabaseRefusal, assertDisposableDatabaseUrl, isDisposableDatabaseUrl } from './sandbox-database';

describe('CONT-21 sandbox database guard', () => {
  it('accepts loopback hosts with a sandbox_ database and never returns the password', () => {
    for (const u of ['postgres://u:pw@localhost:54330/sandbox_run1', 'postgresql://u:pw@127.0.0.1/sandbox_a', 'postgres://u:pw@[::1]:5433/sandbox_a_b', 'postgres://u@127.5.6.7/sandbox_x']) {
      const t = assertDisposableDatabaseUrl(u);
      expect(JSON.stringify(t)).not.toContain('pw');
      expect(t.database.startsWith('sandbox_')).toBe(true);
    }
    expect(assertDisposableDatabaseUrl('postgres://u:pw@localhost:54330/sandbox_run1')).toEqual({ host: 'localhost', port: 54330, database: 'sandbox_run1' });
  });
  it('refuses every non-loopback host (managed, hyperdrive, LAN, lookalike)', () => {
    for (const u of [
      'postgres://u:p@ep-cool-123.us-east-2.aws.neon.tech/sandbox_x', 'postgres://u:p@db.supabase.co/sandbox_x', 'postgres://u:p@10.0.0.5/sandbox_x', 'postgres://u:p@192.168.1.10/sandbox_x',
      'postgres://u:p@localhost.evil.example/sandbox_x', 'postgres://u:p@127.0.0.1.evil.example/sandbox_x', 'postgres://u:p@0.0.0.0/sandbox_x', 'postgres://u:p@example.com/sandbox_x',
    ]) expect(() => assertDisposableDatabaseUrl(u), u).toThrow(SandboxDatabaseRefusal);
  });
  it('refuses a local database that is not sandbox_-prefixed (a shared DB on localhost is not disposable)', () => {
    for (const name of ['postgres', 'echogrid', 'ccp_scratch', 'production', 'sandbox', 'Sandbox_x', 'sandbox_Bad-Name', 'sandbox_']) {
      expect(isDisposableDatabaseUrl(`postgres://u:p@localhost/${name}`), name).toBe(false);
    }
  });
  it('refuses malformed and non-postgres strings', () => {
    for (const u of ['', 'not a url', 'mysql://u:p@localhost/sandbox_x', 'http://localhost/sandbox_x']) expect(isDisposableDatabaseUrl(u), u).toBe(false);
  });
});
