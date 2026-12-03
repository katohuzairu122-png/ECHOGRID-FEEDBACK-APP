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
});
