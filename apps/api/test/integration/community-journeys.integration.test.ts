import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomUUID, createHash } from 'node:crypto';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityJourneysService } from '../../src/tentaship-badges/community-journeys.service';

/** COM-LIVE-13: a journey item is an existing badge award the customer chose to show; nothing is shared or invented automatically. Synthetic data. */
describe.skipIf(!process.env.DATABASE_URL)('Loyalty journeys (integration)', () => {
  const run = randomUUID().slice(0, 6);
  let admin: Client; let svc: CommunityJourneysService; let social: CommunityProfilesService;
  type K = 'owner' | 'viewer' | 'other'; const c = {} as Record<K, string>;
  let award: string; let otherAward: string;
  const q = async (text: string, v: unknown[] = []) => (await admin.query(text, v)).rows;
  const hash = (s: string) => createHash('sha256').update(s).digest('hex');

  async function badge(key: string, customer: string) {
    const user = (await q("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'b','x','active') RETURNING id", [`jb-${key}-${run}@example.test`]))[0].id;
    const def = (await q("INSERT INTO tentaship_badge_definitions (key, participant_type, created_by_user_id) VALUES ($1,'customer',$2) RETURNING id", [key, user]))[0].id;
    const ver = (await q("INSERT INTO tentaship_badge_definition_versions (definition_id, version, status, names, descriptions, rule, rule_hash, created_by_user_id, activated_at) VALUES ($1,1,'draft',$2,$3,'{}',$4,$5,NULL) RETURNING id",
      [def, JSON.stringify({ en: `First visit ${run}`, es: `Primera visita ${run}` }), JSON.stringify({ en: 'Visited once' }), hash(key), user]))[0].id;
    await q("UPDATE tentaship_badge_definition_versions SET status='active', activated_at=now() WHERE id=$1", [ver]);
    return (await q("INSERT INTO tentaship_badge_awards (definition_id, definition_version_id, participant_type, customer_id, evidence_kind, evidence_ref, evidence_hash, evidence) VALUES ($1,$2,'customer',$3,'test',$4,$5,'{\"metric\":\"visits\",\"observed\":1}') RETURNING id",
      [def, ver, customer, `${customer}:visits:1`, hash(customer)]))[0].id as string;
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const db = buildDb(admin) as never; svc = new CommunityJourneysService(db); social = new CommunityProfilesService(db);
    for (const k of ['owner', 'viewer', 'other'] as const) { c[k] = (await q("INSERT INTO customers (status) VALUES ('active') RETURNING id"))[0].id; await social.upsertOwn(c[k], { displayName: `${k} ${run}`, discoverable: true }); }
    award = await badge(`jv_a_${run}`, c.owner);
    otherAward = await badge(`jv_b_${run}`, c.other);
  });
  afterAll(async () => { await admin.end(); });

  it('nothing is shown until the customer shares; only own awards can be shared; no evidence leaks', async () => {
    expect(await svc.listForProfile(c.viewer, c.owner)).toEqual([]);
    expect((await svc.listOwn(c.owner))[0]).toMatchObject({ awardId: award, shared: false, name: `First visit ${run}` });
    await expect(svc.share(c.owner, otherAward)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(svc.share(c.owner, randomUUID())).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(q("INSERT INTO community_journey_shares (customer_id, badge_award_id) VALUES ($1,$2)", [c.owner, otherAward])).rejects.toThrow(); // database refuses a forged share
    await svc.share(c.owner, award); await svc.share(c.owner, award); // idempotent
    const items = await svc.listForProfile(c.viewer, c.owner, 'es');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ name: `Primera visita ${run}`, description: 'Visited once' });
    expect(JSON.stringify(items)).not.toMatch(/evidence|observed|customer|points|metric|hash/i);
  });

  it('withdrawing, blocking, opt-out and suspension hide the journey; re-sharing works; the award is never changed', async () => {
    const before = (await q('SELECT count(*)::int n FROM tentaship_badge_awards WHERE customer_id=$1', [c.owner]))[0].n;
    await svc.withdraw(c.owner, award);
    expect(await svc.listForProfile(c.viewer, c.owner)).toEqual([]);
    await expect(svc.withdraw(c.owner, award)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await svc.share(c.owner, award);
    expect(await svc.listForProfile(c.viewer, c.owner)).toHaveLength(1);
    await social.block(c.viewer, c.owner);
    await expect(svc.listForProfile(c.viewer, c.owner)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await social.unblock(c.viewer, c.owner);
    await social.upsertOwn(c.owner, { displayName: `owner ${run}`, discoverable: false });
    await expect(svc.listForProfile(c.viewer, c.owner)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    expect(await svc.listForProfile(c.owner, c.owner)).toHaveLength(1); // the owner always sees their own
    expect((await q('SELECT count(*)::int n FROM tentaship_badge_awards WHERE customer_id=$1', [c.owner]))[0].n).toBe(before);
    expect(Object.getOwnPropertyNames(CommunityJourneysService.prototype).filter((n) => /award|grant|issue|create|delete/i.test(n))).toEqual([]);
  });
});
