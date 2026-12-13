import { describe, expect, it } from 'vitest';
import { inspectInfrastructure } from './infrastructure-diagnostics';
import { inspectDatabase, IDENTITY_SQL, TABLE_COUNT_SQL, LEDGER_SQL } from './database-diagnostics';
import journal from '../../../drizzle/meta/_journal.json';

const cfEnv = { TECC_INFRA_DIAGNOSTICS_ENABLED: 'true', TECC_CF_ACCOUNT_ID: 'a'.repeat(32), TECC_CF_METADATA_TOKEN: 'synthetic-token', TECC_CF_API_WORKER: 'api-test', TECC_CF_WEB_WORKER: 'web-test', TECC_CF_QUEUE_NAMES: 'jobs-test,dead-test' };
const dbEnv = { TECC_DATABASE_DIAGNOSTICS_ENABLED: 'true', TECC_EXPECTED_DATABASE: 'testdb', TECC_EXPECTED_DIAGNOSTICS_ROLE: 'diagnostics_test', TECC_EXPECTED_BRANCH: 'br-synthetic-test' };
const identity = { db: 'testdb', role: 'diagnostics_test', branch: 'br-synthetic-test', readonly: 'on', rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolbypassrls: false, rolreplication: false, broadread: false, broadwrite: false };

describe('GOV-ENG-05 provider metadata', () => {
  it('does not contact a provider when disabled or configuration is invalid', async () => {
    const fail = async () => { throw new Error('unexpected fetch'); };
    expect((await inspectInfrastructure({}, fail)).apiDeployments.status).toBe('not-configured');
    expect((await inspectInfrastructure({ ...cfEnv, TECC_CF_API_WORKER: '../other' }, fail)).apiDeployments.status).toBe('not-configured');
  });
  it('only reads fixed provider endpoints and projects aggregate metadata', async () => {
    const calls: string[] = [];
    const report = await inspectInfrastructure(cfEnv, async (url, init) => {
      calls.push(url);
      expect(init.method).toBe('GET');
      expect(init.redirect).toBe('error');
      expect(url).toMatch(/^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\//);
      const result = url.includes('/queues?') ? [{ queue_name: 'jobs-test', secret: 'synthetic-secret' }, { queue_name: 'unrelated' }] : url.endsWith('/deployments') ? { deployments: [{ id: 'a', secret: 'synthetic-secret' }] } : [{ cron: '* * * * *' }];
      return Response.json({ success: true, result });
    });
    expect(calls).toHaveLength(5);
    expect(report.apiDeployments.count).toBe(1);
    expect(report.apiSchedules.count).toBe(1);
    expect(report.configuredQueuesSeen.count).toBe(1);
    expect(report.availability).toBe('unknown');
    expect(JSON.stringify(report)).not.toContain('synthetic-secret');
  });
  it('distinguishes provider failure and malformed responses from zero', async () => {
    const report = await inspectInfrastructure(cfEnv, async (url) => {
      if (url.endsWith('/deployments')) return new Response('synthetic-secret', { status: 403 });
      if (url.endsWith('/schedules')) return Response.json({ success: true, result: [] });
      throw new Error('synthetic-secret');
    });
    expect(report.apiDeployments).toEqual({ status: 'unavailable', count: null });
    expect(report.apiSchedules).toEqual({ status: 'observed', count: 0 });
    expect(report.configuredQueuesSeen.count).toBeNull();
    expect(JSON.stringify(report)).not.toContain('synthetic-secret');
  });
});

describe('GOV-ENG-06 database diagnostics', () => {
  it('is off by default and does not issue SQL', async () => {
    let calls = 0;
    const report = await inspectDatabase({}, async () => { calls++; return { rows: [] }; });
    expect(calls).toBe(0);
    expect(report.status).toBe('not-configured');
  });
  it('uses only a bounded read-only transaction and compares actual migration identities', async () => {
    const calls: string[] = [];
    const report = await inspectDatabase(dbEnv, async (sql) => {
      calls.push(sql);
      if (sql === IDENTITY_SQL) return { rows: [identity] };
      if (sql === TABLE_COUNT_SQL) return { rows: [{ count: 25 }] };
      if (sql === LEDGER_SQL) return { rows: journal.entries.map((entry) => ({ stamp: String(entry.when) })) };
      return { rows: [] };
    });
    expect(calls[0]).toBe('BEGIN READ ONLY');
    expect(calls[calls.length - 1]).toBe('ROLLBACK');
    expect(report.status).toBe('observed');
    expect(report.missingMigrations).toBe(0);
    expect(report.unexpectedMigrations).toBe(0);
    expect(report.duplicateMigrationEntries).toBe(0);
    expect(report.publicTableCount).toBe(25);
    expect(report.recoveryReadiness).toBe('unverified');
  });
  it('stops before catalog and ledger reads for wrong identity, missing branch or elevated role', async () => {
    for (const row of [{ ...identity, branch: null }, { ...identity, db: 'other' }, { ...identity, rolsuper: true }, { ...identity, broadread: true }, { ...identity, readonly: 'off' }]) {
      const calls: string[] = [];
      const report = await inspectDatabase(dbEnv, async (sql) => { calls.push(sql); return { rows: sql === IDENTITY_SQL ? [row] : [] }; });
      expect(report.status).toBe('identity-mismatch');
      expect(calls).not.toContain(TABLE_COUNT_SQL);
      expect(calls).not.toContain(LEDGER_SQL);
      expect(calls[calls.length - 1]).toBe('ROLLBACK');
    }
  });
  it('reports missing, unexpected and duplicate migrations without raw ledger values', async () => {
    const report = await inspectDatabase(dbEnv, async (sql) => {
      if (sql === IDENTITY_SQL) return { rows: [identity] };
      if (sql === TABLE_COUNT_SQL) return { rows: [{ count: 1 }] };
      if (sql === LEDGER_SQL) return { rows: [{ stamp: '1' }, { stamp: '1' }] };
      return { rows: [] };
    });
    expect(report.missingMigrations).toBe(journal.entries.length);
    expect(report.unexpectedMigrations).toBe(1);
    expect(report.duplicateMigrationEntries).toBe(1);
  });
  it('redacts database failures and rolls back', async () => {
    const calls: string[] = [];
    const report = await inspectDatabase(dbEnv, async (sql) => {
      calls.push(sql);
      if (sql === IDENTITY_SQL) throw new Error('synthetic-secret');
      return { rows: [] };
    });
    expect(report.status).toBe('unavailable');
    expect(JSON.stringify(report)).not.toContain('synthetic-secret');
    expect(calls[calls.length - 1]).toBe('ROLLBACK');
  });
});
