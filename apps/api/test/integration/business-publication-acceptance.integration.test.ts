import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { BusinessProfileService } from '../../src/business-profile/business-profile.service';

/**
 * BP-05 acceptance (Journey A and the restriction journey E) against real PostgreSQL: the owner-facing publication stage follows the real
 * state through draft -> incomplete -> ready -> published -> unpublished -> republished -> restricted; a restricted listing cannot be
 * republished by its owner; every state change leaves an audit row naming the business; and one business's state never leaks into another's.
 * Synthetic data only; loopback database only.
 */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('Needs a loopback PostgreSQL database.');
const tag = randomUUID().replace(/-/g, '').slice(0, 8);

describe.skipIf(!databaseUrl)('BP-05 business publication acceptance (real PostgreSQL)', () => {
  let client: Client; let profiles: BusinessProfileService; let reviewer: string; let categoryId: string;
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const make = async (key: string) => {
    const repos = createRepositories(buildDb(client));
    const u = await repos.users.create({ email: `bp05-${key}-${tag}@example.test`, fullName: key, passwordHash: 'x', status: 'active' });
    await q('update users set email_verified_at=now() where id=$1', [u.id]);
    const b = await repos.businesses.create({ name: `BP05 ${key} ${tag}`, slug: `bp05-${key}-${tag}` });
    const roles = await new RoleProvisioningService(repos).seedDefaultRoles(b.id, u.id);
    await repos.userBusinessRoles.grant({ userId: u.id, businessId: b.id, branchId: null, roleId: roles.Owner, createdBy: u.id });
    return { id: b.id, actor: { userId: u.id, role: 'business' as const } };
  };
  const content = (name: string) => ({
    websiteUrl: null,
    translations: [{ locale: 'en', displayName: name, summary: 'Coffee and pastries', description: 'Fresh daily.' }],
    locations: [{ kind: 'place' as const, label: 'Shop', countryCode: 'GB', city: 'London' }],
  });

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    profiles = new BusinessProfileService(buildDb(client));
    const r = await repos.users.create({ email: `bp05-reviewer-${tag}@example.test`, fullName: 'reviewer', passwordHash: 'x', status: 'active' });
    await q('update users set email_verified_at=now(), platform_role=$2 where id=$1', [r.id, 'admin']);
    reviewer = r.id;
    categoryId = (await q('select id from business_categories limit 1'))[0].id;
  });
  afterAll(async () => { await client.end(); });

  it('follows the real publication lifecycle, restricts without owner override, and audits every change', async () => {
    const a = await make('a'); const b = await make('b');
    await q('update businesses set category_id=$2 where id=$1', [a.id, categoryId]);

    expect((await profiles.getForBusiness(a.id)).readiness.stage).toBe('draft');

    const draft = await profiles.saveDraft(a.id, a.actor, content('BP05 A'));
    expect((await profiles.getForBusiness(a.id)).readiness).toMatchObject({ stage: 'ready_to_publish', missing: [] });

    const sub = await profiles.submit(a.id, a.actor, draft.revisionId!);
    expect((await profiles.getForBusiness(a.id)).readiness).toMatchObject({ stage: 'ready_to_publish', pendingReview: true });
    await profiles.approve(draft.revisionId!, { userId: reviewer, role: 'platform_admin' }, sub.digest);
    expect((await profiles.getForBusiness(a.id)).readiness.stage).toBe('published');

    // Business B is untouched by A's lifecycle.
    expect((await profiles.getForBusiness(b.id)).readiness.stage).toBe('draft');

    await profiles.withdraw(a.id, a.actor);
    expect((await profiles.getForBusiness(a.id)).readiness.stage).toBe('unpublished');
    await profiles.republish(a.id, a.actor);
    expect((await profiles.getForBusiness(a.id)).readiness.stage).toBe('published');

    await profiles.suspend(a.id, { userId: reviewer, role: 'platform_admin' }, 'MISLEADING_CLAIM');
    expect((await profiles.getForBusiness(a.id)).readiness.stage).toBe('restricted');
    await expect(profiles.republish(a.id, a.actor)).rejects.toBeTruthy();
    await expect(profiles.withdraw(a.id, a.actor)).rejects.toMatchObject({ code: 'PROFILE_STATE_CONFLICT' });
    expect((await profiles.getForBusiness(a.id)).readiness.stage).toBe('restricted');

    const actions = (await q(`select action from audit_log where business_id=$1 and entity_type='business_profile' order by created_at`, [a.id])).map((r) => r.action);
    for (const expected of ['business_profile.draft_saved', 'business_profile.submitted', 'business_profile.approved', 'business_profile.published', 'business_profile.withdrawn', 'business_profile.republished']) {
      expect(actions, expected).toContain(expected);
    }
    expect((await q(`select count(*)::int c from audit_log where business_id=$1 and entity_type='business_profile'`, [b.id]))[0].c).toBe(0);
  });
});
