import { createHash, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessProfileService, type ProfileActor } from '../../src/business-profile/business-profile.service';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { B2bParticipationService } from '../../src/b2b/b2b-participation.service';
import { appDbOf } from './runtime-db';

/**
 * Shared synthetic fixture for the B2B-EXT-10 integration suites: real Postgres, real services, no mocks.
 * Creates verified, enrolled, published businesses on a chosen plan; `close()` soft-deletes them and retires
 * any terms version this fixture had to create. Names use letters only (digit runs trip the profile phone rule).
 */
export type B2bFixture<K extends string = string> = Awaited<ReturnType<typeof createB2bFixture<K>>>;

export async function createB2bFixture<K extends string>(label: string, _keys: readonly K[]) {
  const run = [...randomUUID().replace(/-/g, '')].slice(0, 8).map((c) => 'ghijklmnop'[parseInt(c, 16) % 10]).join('');
  const admin = new Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  const db = buildDb(admin);
  const repos = createRepositories(db);
  const profiles = new BusinessProfileService(db);
  const participation = new B2bParticipationService(appDbOf(db), async () => undefined);
  const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows as T[];
  const user = async (name: string, platformRole: string | null = null) =>
    (await q<{ id: string }>('INSERT INTO users(email,password_hash,full_name,status,platform_role) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [`${label}-${name}-${run}@example.test`, 'unused', name, 'active', platformRole]))[0]!.id;
  const ownerUser = await user('owner');
  const moderator = await user('moderator', 'admin');
  const businessIds: string[] = [];
  const biz = {} as Record<K, string>;
  const handle = {} as Record<K, string>;
  const roles = {} as Record<K, Record<string, string>>;

  let syntheticTerms: string | null = null;
  let termsVersionName: string;
  const existing = (await q<{ id: string; version: string }>("SELECT id, version FROM b2b_terms_versions WHERE state = 'active' ORDER BY effective_at DESC LIMIT 1"))[0];
  if (existing) termsVersionName = existing.version;
  else {
    const text = `Synthetic ${label} terms ${run}`;
    syntheticTerms = `${label}-${run}`;
    termsVersionName = syntheticTerms;
    const id = (await q<{ id: string }>("INSERT INTO b2b_terms_versions (version, terms_digest, state) VALUES ($1,$2,'draft') RETURNING id",
      [syntheticTerms, createHash('sha256').update(text).digest('hex')]))[0]!.id;
    await q('INSERT INTO b2b_terms_documents (terms_version_id, terms_text, authored_by_user_id) VALUES ($1,$2,$3)', [id, text, moderator]);
    await q("UPDATE b2b_terms_versions SET state = 'active', effective_at = now() WHERE id = $1", [id]);
  }

  async function setPlan(businessId: string, key: string, status = 'active', trialEndsAt: Date | null = null) {
    await q(`INSERT INTO business_subscriptions (business_id, plan_id, status, trial_ends_at, current_period_end)
      SELECT $1, id, $3, $4, CASE WHEN $3 = 'active' THEN now() + interval '30 days' END FROM subscription_plans WHERE key = $2
      ON CONFLICT (business_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, status = EXCLUDED.status,
        trial_ends_at = EXCLUDED.trial_ends_at, current_period_end = EXCLUDED.current_period_end`, [businessId, key, status, trialEndsAt]);
  }

  /**
   * `adopt` (B2B-EXT-11C, browser acceptance only) makes an EXISTING business created through the real sign-up flow commercially
   * ready on behalf of its real owner: profile, plan, verification, terms acceptance and enrolment, using the same services.
   * Its default roles were already seeded by the product, so none are granted here, and `close()` leaves it untouched.
   */
  async function makeBusiness(key: K, plan: string, opts: { enrolled: boolean; adopt?: { businessId: string; ownerUserId: string } }) {
    const ownerId = opts.adopt?.ownerUserId ?? ownerUser;
    const b = opts.adopt ? { id: opts.adopt.businessId } : await repos.businesses.create({ name: `Extten ${run} ${key}`, slug: `ext10-${run}-${key}` });
    biz[key] = b.id;
    if (!opts.adopt) businessIds.push(b.id);
    await q('UPDATE businesses SET category_id = (SELECT id FROM business_categories LIMIT 1) WHERE id = $1', [b.id]);
    const owner = { userId: ownerId, role: 'business' } as ProfileActor;
    const draft = await profiles.saveDraft(b.id, owner, {
      websiteUrl: `https://example.test/${key}`,
      translations: [{ locale: 'en', displayName: `Extten ${run} ${key}`, summary: 'Synthetic summary', description: 'Synthetic description.' }],
      locations: [{ kind: 'place', label: 'Main site', countryCode: 'GB', city: 'London' }],
    });
    const submitted = await profiles.submit(b.id, owner, draft.revisionId!);
    await profiles.approve(submitted.revisionId!, { userId: moderator, role: 'platform_admin' } as ProfileActor, submitted.digest);
    handle[key] = (await q<{ profile_handle: string }>('SELECT profile_handle FROM business_public_profiles WHERE business_id = $1', [b.id]))[0]!.profile_handle;
    await setPlan(b.id, plan);
    if (!opts.adopt) {
      const seeded = await new RoleProvisioningService(repos).seedDefaultRoles(b.id, ownerUser);
      roles[key] = seeded as unknown as Record<string, string>;
      await repos.userBusinessRoles.grant({ userId: ownerUser, businessId: b.id, branchId: null, roleId: seeded.Owner, createdBy: ownerUser });
    }
    if (!opts.enrolled) return b.id;
    await q('INSERT INTO business_verifications(business_id) VALUES ($1) ON CONFLICT DO NOTHING', [b.id]);
    for (const state of ['pending', 'under_review', 'verified']) {
      await q(`UPDATE business_verifications SET state=$2, version=version+1,
        verified_at = CASE WHEN $2='verified' THEN now() END, expires_at = CASE WHEN $2='verified' THEN now() + interval '300 days' END
        WHERE business_id=$1 AND state <> $2`, [b.id, state]);
    }
    const { acceptanceRef } = await participation.recordAcceptance({ businessId: b.id, authenticatedUserId: ownerId, termsVersion: termsVersionName });
    await participation.enroll({ businessId: b.id, consentingUserId: ownerId, platformAdminId: moderator, termsVersion: termsVersionName, acceptanceRef });
    return b.id;
  }

  return {
    run, admin, db, repos, q, ownerUser, moderator, biz, handle, roles, setPlan, makeBusiness,
    actor: (businessId: string) => ({ businessId, userId: ownerUser }),
    errorCode: async (promise: Promise<unknown>) => {
      try { await promise; } catch (error) { return (error as { code?: string }).code ?? 'NO_CODE'; }
      return 'NO_ERROR';
    },
    async close() {
      for (const id of businessIds) await q('UPDATE businesses SET is_deleted = true, deleted_at = now() WHERE id = $1', [id]);
      // The guard allows active -> retired only; leave no synthetic terms active for later suites.
      if (syntheticTerms) await q("UPDATE b2b_terms_versions SET state = 'retired', retired_at = now() WHERE version = $1 AND state = 'active'", [syntheticTerms]);
      await admin.end();
    },
  };
}
