import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { CommunicationService } from '../../src/communications/communication.service';
import { KioskService } from '../../src/kiosk-terminal/kiosk.service';
import { appDbOf } from '../helpers/runtime-db';

const PEPPER = 'k'.repeat(48);

/**
 * CONT-23: authenticated cross-business adversarial acceptance for the CCP services. A caller holding a perfectly valid identity in business B, who learns the id of a
 * business A object, must be unable to read, change, schedule, cancel or revoke it, and must never see it in a listing. Not-found (never forbidden) so existence is not confirmed.
 */
describe.skipIf(!process.env.DATABASE_URL)('CCP cross-business isolation (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let comms: CommunicationService;
  let kiosk: KioskService;
  let bizA: string; let bizB: string; let owner: string; let branchA: string; let branchB: string;
  let campaignA: string; let terminalA: string;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    const repos = createRepositories(db);
    comms = new CommunicationService(appDbOf(db), []);
    kiosk = new KioskService(appDbOf(db));
    owner = (await repos.users.create({ email: `xt-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    const svc = new BusinessService(appDbOf(db));
    bizA = (await svc.createBusiness({ name: `XT A ${run}` } as never, owner)).businessId;
    bizB = (await svc.createBusiness({ name: `XT B ${run}` } as never, owner)).businessId;
    const branch = async (b: string, n: string) => (await admin.query('INSERT INTO branches (business_id, name, slug) VALUES ($1,$2,$3) RETURNING id', [b, n, `${n.toLowerCase()}-${run}`])).rows[0].id as string;
    branchA = await branch(bizA, 'A1'); branchB = await branch(bizB, 'B1');
    campaignA = (await comms.createCampaign(bizA, owner, { name: 'A only', channel: 'email', subject: 's', body: 'hello', audience: { kind: 'all_members' } })).id;
    terminalA = (await kiosk.register(bizA, owner, { label: 'A kiosk', branchId: branchA }, PEPPER)).terminal.id;
    await comms.createCampaign(bizB, owner, { name: 'B only', channel: 'email', subject: 's', body: 'hello', audience: { kind: 'all_members' } });
    await kiosk.register(bizB, owner, { label: 'B kiosk', branchId: branchB }, PEPPER);
  });
  afterAll(async () => { await admin.end(); });

  it('campaigns: B cannot read, schedule or cancel an A campaign and never lists it', async () => {
    await expect(comms.getCampaign(bizB, campaignA)).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(comms.schedule(bizB, campaignA, new Date(Date.now() + 3_600_000))).rejects.toMatchObject({ status: 404 });
    await expect(comms.cancel(bizB, campaignA, new Date())).rejects.toMatchObject({ status: 404 });
    expect((await comms.listCampaigns(bizB)).map((c) => c.id)).not.toContain(campaignA);
    const still = await comms.getCampaign(bizA, campaignA);
    expect(still.status).toBe('draft');
  });

  it('communications policy is per business: B setting a policy leaves A untouched', async () => {
    const before = await comms.getPolicy(bizA);
    await comms.setPolicy(bizB, owner, { frequencyMax: 7, frequencyWindowHours: 24, enabledChannels: ['email'] });
    expect(await comms.getPolicy(bizA)).toEqual(before);
  });

  it('kiosk: B cannot revoke an A terminal, revokeAll in B leaves A active, and listings never cross', async () => {
    await expect(kiosk.revoke(bizB, terminalA, owner, new Date())).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(await kiosk.revokeAll(bizB, owner, new Date())).toBe(1);
    const a = await kiosk.list(bizA);
    expect(a.find((t) => t.id === terminalA)?.status).toBe('active');
    expect((await kiosk.list(bizB)).map((t) => t.id)).not.toContain(terminalA);
  });

  it('kiosk: a terminal cannot be registered against another business branch', async () => {
    await expect(kiosk.register(bizB, owner, { label: 'x', branchId: branchA }, PEPPER)).rejects.toMatchObject({ status: 404 });
  });
});
