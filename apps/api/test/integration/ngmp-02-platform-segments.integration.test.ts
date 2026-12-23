import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { PlatformSegmentService } from '../../src/platform/segments/segment.service';
import { appDbOf } from '../helpers/runtime-db';

describe.skipIf(!process.env.DATABASE_URL)('NGMP-02 platform segments (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  const industry = `ngmp02-${run}`;
  let admin: Client;
  let svc: PlatformSegmentService;
  let owner: string;
  const segmentIds: string[] = [];

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    svc = new PlatformSegmentService(appDbOf(db));
    const repos = createRepositories(db);
    owner = (await repos.users.create({ email: `ngmp02-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    const bs = new BusinessService(appDbOf(db));
    // Six businesses in the test industry (above the reporting threshold), one in another industry; the first two have 2 active members each.
    const ids: string[] = [];
    for (let i = 0; i < 6; i += 1) ids.push((await bs.createBusiness({ name: `NGMP02 ${run} ${i}` } as never, owner)).businessId);
    const other = (await bs.createBusiness({ name: `NGMP02 ${run} other` } as never, owner)).businessId;
    await admin.query('UPDATE businesses SET industry = $1 WHERE id = ANY($2)', [industry, ids]);
    await admin.query("UPDATE businesses SET industry = 'unrelated' WHERE id = $1", [other]);
    for (let n = 0; n < 2; n += 1) {
      const c = await repos.customers.create({ phone: `+1558${Math.floor(Math.random() * 1e9)}${n}`, fullName: `c${n}` } as never);
      for (const biz of ids.slice(0, 2)) await repos.customerMemberships.create({ customerId: c.id, businessId: biz, status: 'active' as never, onboardingSource: 'integration_test', onboardingReference: run } as never);
    }
  });
  afterAll(async () => {
    if (segmentIds.length) await admin.query('DELETE FROM platform_segments WHERE id = ANY($1)', [segmentIds]);
    await admin.end();
  });

  it('counts only the matching population and honours AND semantics', async () => {
    const all = await svc.count('business', [{ field: 'industry', op: 'eq', value: industry }]);
    expect(all).toMatchObject({ count: 6, suppressed: false });
    const withMembers = await svc.count('business', [{ field: 'industry', op: 'eq', value: industry }, { field: 'activeMembers', op: 'gte', value: 2 }]);
    expect(withMembers).toMatchObject({ count: null, suppressed: true }); // two businesses: below the threshold, so the real number is withheld
    const none = await svc.count('business', [{ field: 'industry', op: 'eq', value: `no-such-${run}` }]);
    expect(none).toMatchObject({ count: null, suppressed: true });
  });

  it('is case-insensitive for industry and refuses an unknown field even if the schema were bypassed', async () => {
    expect((await svc.count('business', [{ field: 'industry', op: 'eq', value: industry.toUpperCase() }])).count).toBe(6);
    await expect(svc.count('business', [{ field: 'passwordHash', op: 'eq', value: 'x' }])).rejects.toThrow('SEGMENT_FIELD_NOT_ALLOWED');
  });

  it('counts customers by active membership and returns no member data', async () => {
    const result = await svc.count('customer', [{ field: 'membershipCount', op: 'gte', value: 0 }]);
    expect(Object.keys(result).sort()).toEqual(['count', 'evaluatedAt', 'suppressed']);
  });

  it('saves a versioned segment, appends a version on edit, keeps the audience fixed and archives', async () => {
    const created = await svc.create(owner, PlatformSegmentService.parse({ audience: 'business', name: 'Cafes', rules: [{ field: 'industry', op: 'eq', value: industry }] }));
    segmentIds.push(created.id);
    expect(created.version).toBe(1);
    const edited = await svc.update(owner, created.id, PlatformSegmentService.parse({ audience: 'business', name: 'Cafes v2', rules: [{ field: 'status', op: 'eq', value: 'active' }] }));
    expect(edited).toMatchObject({ version: 2, name: 'Cafes v2' });
    const versions = (await admin.query('SELECT version FROM platform_segment_versions WHERE segment_id = $1 ORDER BY version', [created.id])).rows.map((r) => r.version);
    expect(versions).toEqual([1, 2]);
    await expect(svc.update(owner, created.id, PlatformSegmentService.parse({ audience: 'customer', name: 'x', rules: [{ field: 'status', op: 'eq', value: 'active' }] }))).rejects.toThrow('audience');
    await svc.archive(created.id);
    await expect(svc.update(owner, created.id, PlatformSegmentService.parse({ audience: 'business', name: 'again', rules: [{ field: 'status', op: 'eq', value: 'active' }] }))).rejects.toThrow('archived');
    await expect(svc.archive(created.id)).rejects.toThrow('not found');
  });
});
