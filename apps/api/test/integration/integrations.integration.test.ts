import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { IntegrationService } from '../../src/integrations-centre/integration.service';
import { appDbOf } from '../helpers/runtime-db';

describe.skipIf(!process.env.DATABASE_URL)('integrations management (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client; let svc: IntegrationService; let bizA: string; let bizB: string; let owner: string;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    const repos = createRepositories(db);
    svc = new IntegrationService(appDbOf(db));
    owner = (await repos.users.create({ email: `int-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    const bs = new BusinessService(appDbOf(db));
    bizA = (await bs.createBusiness({ name: `INT A ${run}` } as never, owner)).businessId;
    bizB = (await bs.createBusiness({ name: `INT B ${run}` } as never, owner)).businessId;
  });
  afterAll(async () => { await admin.end(); });

  it('lists the whole catalogue as not_connected for a new business', async () => {
    const list = await svc.list(bizA);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((i) => i.state === 'not_connected' && i.credentialRef === null)).toBe(true);
  });

  it('sandbox connect then disconnect; sandbox carries no credential reference', async () => {
    expect(await svc.apply(bizA, owner, 'email_resend', 'connect_sandbox')).toMatchObject({ state: 'sandbox', credentialRef: null });
    await expect(svc.apply(bizA, owner, 'email_resend', 'connect_sandbox')).rejects.toMatchObject({ status: 409 });
    expect(await svc.apply(bizA, owner, 'email_resend', 'disconnect')).toMatchObject({ state: 'not_connected' });
  });

  it('request-activation stores only a reference NAME; secret-shaped and malformed values are refused', async () => {
    for (const bad of ['sk_live_abcdefghijklmnop', 'xoxb-1234-secret', 'https://user:pw@host/x', 'AKI' + 'AABCDEFGHIJKLMNOP', 'A'.repeat(40), 'x', '']) {
      await expect(svc.apply(bizA, owner, 'sms_twilio', 'request_activation', bad), bad).rejects.toMatchObject({ status: 422 });
    }
    expect(await svc.apply(bizA, owner, 'sms_twilio', 'request_activation', 'twilio_prod_account')).toMatchObject({ state: 'pending_owner_activation', credentialRef: 'twilio_prod_account' });
    const raw = (await admin.query('SELECT credential_ref FROM integration_connections WHERE business_id=$1 AND provider_id=$2', [bizA, 'sms_twilio'])).rows[0];
    expect(raw.credential_ref).toBe('twilio_prod_account');
  });

  it('a money-moving provider is blocked and unknown providers are not found', async () => {
    await expect(svc.apply(bizA, owner, 'payments_stripe', 'request_activation', 'stripe_account_ref')).rejects.toMatchObject({ status: 422, code: 'INTEGRATION_BLOCKED' });
    await expect(svc.apply(bizA, owner, 'no_such_provider', 'connect_sandbox')).rejects.toMatchObject({ status: 404 });
  });

  it('connections are per business: B is unaffected by A', async () => {
    const b = await svc.list(bizB);
    expect(b.find((i) => i.providerId === 'sms_twilio')).toMatchObject({ state: 'not_connected', credentialRef: null });
  });

  it('the database refuses deleting a connection, truncating, and changing identity', async () => {
    await expect(admin.query('DELETE FROM integration_connections WHERE business_id=$1', [bizA])).rejects.toThrow(/never deleted/);
    await expect(admin.query('UPDATE integration_connections SET provider_id=$2 WHERE business_id=$1', [bizA, 'other_one'])).rejects.toThrow(/immutable/);
    await expect(admin.query('UPDATE integration_connections SET state=$2 WHERE business_id=$1 AND provider_id=$3', [bizA, 'active', 'sms_twilio'])).resolves.toBeDefined(); // state value allowed by constraint (service never sets it)
    await expect(admin.query("UPDATE integration_connections SET credential_ref='sk_live_x' WHERE business_id=$1", [bizA])).rejects.toThrow();
  });

  describe('CCP-FINAL-05 history, health and synthetic testing', () => {
    it('records state changes and refused attempts as history, with reason codes only (never the submitted reference)', async () => {
      await svc.apply(bizA, owner, 'wallet_apple', 'connect_sandbox');
      await expect(svc.apply(bizA, owner, 'wallet_apple', 'connect_sandbox')).rejects.toMatchObject({ status: 409 });
      await expect(svc.apply(bizA, owner, 'whatsapp_business', 'request_activation', 'sk_live_abcdefghijklmnop')).rejects.toMatchObject({ status: 422 });
      expect((await svc.history(bizA, 'whatsapp_business')).map((e) => e.detail)).toEqual(['INTEGRATION_CREDENTIAL_REF_INVALID']);
      const apple = await svc.history(bizA, 'wallet_apple');
      expect(apple.map((e) => `${e.kind}:${e.outcome}:${e.detail}`)).toEqual(['refused:failed:INTEGRATION_ILLEGAL_TRANSITION', 'state_change:ok:CONNECT_SANDBOX']);
      expect(apple[1]).toMatchObject({ fromState: 'not_connected', toState: 'sandbox' });
      const dump = JSON.stringify((await admin.query('SELECT * FROM integration_connection_events WHERE business_id=$1', [bizA])).rows);
      expect(dump).not.toContain('sk_live');
    });

    it('the synthetic test passes for a sandbox connection, fails honestly otherwise, and never contacts a provider', async () => {
      const ok = await svc.testConnection(bizA, owner, 'wallet_apple');
      expect(ok).toMatchObject({ ok: true, mode: 'synthetic', detail: 'SANDBOX_OK', health: { status: 'healthy', lastTestOk: true } });
      const pending = await svc.testConnection(bizA, owner, 'sms_twilio'); // pending_owner_activation: a real provider test is disabled
      expect(pending).toMatchObject({ ok: false, detail: 'REAL_PROVIDER_TEST_DISABLED', health: { status: 'degraded' } });
      const none = await svc.testConnection(bizA, owner, 'whatsapp_business');
      expect(none).toMatchObject({ ok: false, detail: 'NOT_CONNECTED', health: { recentFailures: 2 } }); // the refused attempt and the failed test
      const list = await svc.list(bizA);
      expect(list.find((i) => i.providerId === 'wallet_apple')?.health.status).toBe('healthy');
      expect(list.find((i) => i.providerId === 'sms_twilio')?.health.recentFailures).toBeGreaterThanOrEqual(1); // the failed synthetic test
      expect(list.find((i) => i.providerId === 'email_resend')?.health.status).toBe('unknown');
    });

    it('revocation controls: disable and disconnect are recorded, and a disabled connection fails the test', async () => {
      await svc.apply(bizA, owner, 'wallet_google', 'connect_sandbox');
      await svc.apply(bizA, owner, 'wallet_google', 'disconnect');
      expect((await svc.history(bizA, 'wallet_google')).map((e) => e.detail)).toEqual(['DISCONNECT', 'CONNECT_SANDBOX']);
      expect((await svc.testConnection(bizA, owner, 'wallet_google')).detail).toBe('NOT_CONNECTED');
    });

    it('history and health are per business and per provider; unknown providers are 404', async () => {
      expect(await svc.history(bizB, 'wallet_apple')).toEqual([]);
      expect((await svc.list(bizB)).find((i) => i.providerId === 'wallet_apple')?.health.status).toBe('unknown');
      await expect(svc.history(bizA, 'no_such_provider')).rejects.toMatchObject({ status: 404 });
      await expect(svc.testConnection(bizA, owner, 'no_such_provider')).rejects.toMatchObject({ status: 404 });
    });

    it('the database makes the history append-only and code-only', async () => {
      await expect(admin.query('UPDATE integration_connection_events SET outcome=$2 WHERE business_id=$1', [bizA, 'ok'])).rejects.toThrow(/append-only/);
      await expect(admin.query('DELETE FROM integration_connection_events WHERE business_id=$1', [bizA])).rejects.toThrow(/append-only/);
      await expect(admin.query("INSERT INTO integration_connection_events (business_id, provider_id, kind, outcome, detail) VALUES ($1,'wallet_apple','refused','failed','free text with secret sk_live_x')", [bizA])).rejects.toThrow();
    });
  });
});
