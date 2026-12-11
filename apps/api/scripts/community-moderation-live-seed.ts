/**
 * COMMUNITY-SCREEN-WEB-04: seeds a DISPOSABLE local PostgreSQL database for the live Community moderation browser journey.
 * It creates synthetic people only (example.test addresses, synthetic phone numbers): two businesses with published public profiles, four platform
 * administrators, one support-role user, and customers. It refuses any host except localhost and any database name that does not start with "e2e".
 * It switches nothing on: direct publication stays off and no shared system is touched. Output: a JSON file with the credentials the spec signs in with.
 *
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/e2e04 CUSTOMER_JWT_SECRET=... npx tsx scripts/community-moderation-live-seed.ts out.json
 */
import { writeFileSync } from 'node:fs';
import { Client } from 'pg';
import { buildDb } from '../src/db/client';
import { createRepositories } from '../src/repositories';
import { RoleProvisioningService } from '../src/rbac/role-provisioning.service';
import { BusinessProfileService } from '../src/business-profile/business-profile.service';
import { pbkdf2Hash } from '../src/auth/password';
import { signCustomerAccessToken } from '../src/customer-auth/customer-jwt';

const connectionString = process.env.DATABASE_URL;
const url = new URL(connectionString ?? 'postgresql://unset/unset');
if (!['localhost', '127.0.0.1'].includes(url.hostname) || !url.pathname.startsWith('/e2e')) {
  throw new Error('The live moderation seed needs a disposable local database (localhost, name starting with "e2e").');
}
const out = process.argv[2];
const customerSecret = process.env.CUSTOMER_JWT_SECRET;
if (!out || !customerSecret) throw new Error('Usage: community-moderation-live-seed.ts <out.json> with CUSTOMER_JWT_SECRET set');

const client = new Client({ connectionString });
await client.connect();
const db = buildDb(client);
const repos = createRepositories(db);
const run = Date.now().toString(36);
const PASSWORD = 'Synthetic-Journey-Pass-42';
const hash = await pbkdf2Hash(PASSWORD, 1000);
const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;

async function user(label: string, platformRole: 'admin' | 'support' | null) {
  const email = `wb4-${label}-${run}@example.test`.toLowerCase();
  const created = await repos.users.create({ email, fullName: `WB4 ${label}`, passwordHash: hash, status: 'active' });
  await q('update users set email_verified_at=now(), platform_role=$2 where id=$1', [created.id, platformRole]);
  return { id: created.id, email };
}

const admins = {
  profileReviewer: await user('profile-reviewer', 'admin'),
  approver1: await user('approver-1', 'admin'),
  approver2: await user('approver-2', 'admin'),
  moderator: await user('moderator', 'admin'),
  appealReviewer: await user('appeal-reviewer', 'admin'),
  support: await user('support', 'support'),
};

const provisioning = new RoleProvisioningService(repos);
const profiles = new BusinessProfileService(db);
const category = (await q('select id from business_categories limit 1'))[0]?.id as string | undefined;

async function business(key: 'A' | 'B') {
  const owner = await user(`owner-${key}`, null);
  const biz = await repos.businesses.create({ name: `WB4 Cafe ${key} ${run}`, slug: `wb4-${key.toLowerCase()}-${run}` });
  const roles = await provisioning.seedDefaultRoles(biz.id, owner.id);
  await repos.userBusinessRoles.grant({ userId: owner.id, businessId: biz.id, branchId: null, roleId: roles.Owner, createdBy: owner.id });
  if (category) await q('update businesses set category_id=$2 where id=$1', [biz.id, category]);
  const draft = await profiles.saveDraft(biz.id, { userId: owner.id, role: 'business' }, {
    websiteUrl: 'https://cafe.example',
    translations: [{ locale: 'en', displayName: `WB4 Cafe ${key}`, summary: 'Coffee', description: 'Fresh coffee daily.' }],
    locations: [{ kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'London' }],
  });
  const sub = await profiles.submit(biz.id, { userId: owner.id, role: 'business' }, draft.revisionId!);
  await profiles.approve(draft.revisionId!, { userId: admins.profileReviewer.id, role: 'platform_admin' }, sub.digest);
  return { businessId: biz.id, owner };
}
const bizA = await business('A');
const bizB = await business('B');

async function customer(label: string, verifiedPhone: boolean) {
  const phone = `+44770${Math.floor(1e6 + Math.random() * 9e6)}`;
  const id = (await q(`insert into customers(status, phone, phone_verified_at) values ('active', $1, ${verifiedPhone ? 'now()' : 'null'}) returning id`, [phone]))[0].id as string;
  return { id, label, token: await signCustomerAccessToken(id, customerSecret!) };
}
const customers = { reporter: await customer('reporter', true), unverified: await customer('unverified', false), bystander: await customer('bystander', true) };

writeFileSync(out, JSON.stringify({ password: PASSWORD, admins, bizA, bizB, customers, run }, null, 2));
await client.end();
process.stdout.write(`seeded ${out}\n`);
