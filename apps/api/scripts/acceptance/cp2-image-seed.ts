/**
 * CP2-04 local acceptance helper. DISPOSABLE LOCAL DATABASE ONLY (refuses any DATABASE_URL that is not localhost). Prepares the data a browser journey
 * cannot create through the UI quickly: a published business profile, a platform admin, and a verified customer session token.
 *   tsx scripts/acceptance/cp2-image-seed.ts publish-profile <ownerEmail>
 *   tsx scripts/acceptance/cp2-image-seed.ts make-admin <email>
 *   tsx scripts/acceptance/cp2-image-seed.ts customer            -> prints {"customerId","token"}
 *   tsx scripts/acceptance/cp2-image-seed.ts state <postHandle> <published|withdrawn|suspended|expired|restore>
 */
import { Client } from 'pg';
import { readFileSync } from 'node:fs';
import { buildDb } from '../../src/db/client';
import { BusinessProfileService } from '../../src/business-profile/business-profile.service';
import { createRepositories } from '../../src/repositories';
import { pbkdf2Hash } from '../../src/auth/password';
import { signCustomerAccessToken } from '../../src/customer-auth/customer-jwt';

const url = process.env.DATABASE_URL ?? '';
if (!/^postgres(ql)?:\/\/[^/]*(localhost|127\.0\.0\.1)/.test(url) && !/host=\/tmp/.test(url)) throw new Error('Refusing to run: DATABASE_URL must be a local disposable database.');
const [cmd, arg, arg2] = process.argv.slice(2);
const devVar = (name: string) => readFileSync(new URL('../../.dev.vars', import.meta.url).pathname, 'utf8').split('\n').find((l) => l.startsWith(`${name}=`))!.slice(name.length + 1).trim();

const client = new Client({ connectionString: url });
await client.connect();
const q = async (text: string, v: unknown[] = []) => (await client.query(text, v)).rows;
try {
  if (cmd === 'make-admin') {
    await q(`update users set platform_role='admin' where email=$1`, [arg]);
    console.log(JSON.stringify({ ok: true }));
  } else if (cmd === 'publish-profile') {
    const owner = (await q('select id from users where email=$1', [arg]))[0].id as string;
    const biz = (await q('select business_id from user_business_roles where user_id=$1 limit 1', [owner]))[0].business_id as string;
    const reviewer = (await createRepositories(buildDb(client)).users.create({ email: `cp2-reviewer-${Date.now()}@example.test`, fullName: 'Profile reviewer', passwordHash: await pbkdf2Hash('unused-password-1', 1000), status: 'active' })).id;
    const category = (await q('select id from business_categories limit 1'))[0]?.id as string | undefined;
    if (category) await q('update businesses set category_id=$2 where id=$1', [biz, category]);
    const profiles = new BusinessProfileService(buildDb(client));
    const draft = await profiles.saveDraft(biz, { userId: owner, role: 'business' }, {
      websiteUrl: 'https://acceptance.example',
      translations: [{ locale: 'en', displayName: 'Acceptance Cafe', summary: 'Coffee', description: 'Fresh coffee daily.' }],
      locations: [{ kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'London' }],
    });
    const sub = await profiles.submit(biz, { userId: owner, role: 'business' }, draft.revisionId!);
    await profiles.approve(draft.revisionId!, { userId: reviewer, role: 'platform_admin' }, sub.digest);
    console.log(JSON.stringify({ ok: true, businessId: biz }));
  } else if (cmd === 'customer') {
    const id = (await q(`insert into customers (status, phone, phone_verified_at, full_name, email) values ('active', $1, now(), 'Acceptance Customer', $2) returning id`, [`+4477009${Math.floor(10000 + Math.random() * 89999)}`, `cp2-cust-${Date.now()}@example.test`]))[0].id as string;
    console.log(JSON.stringify({ customerId: id, token: await signCustomerAccessToken(id, devVar('CUSTOMER_JWT_SECRET')) }));
  } else if (cmd === 'state') {
    const h = arg!;
    if (arg2 === 'suspended') await q(`update network_posts set state='suspended' where handle=$1`, [h]);
    else if (arg2 === 'withdrawn') await q(`update network_posts set state='withdrawn' where handle=$1`, [h]);
    else if (arg2 === 'expired') await q(`update network_posts set published_at = now() - interval '2 days', expires_at = now() - interval '1 minute' where handle=$1`, [h]);
    else if (arg2 === 'restore' || arg2 === 'published') await q(`update network_posts set state='published', published_at = now(), expires_at = now() + interval '30 days' where handle=$1`, [h]);
    console.log(JSON.stringify({ ok: true, state: (await q('select state, expires_at > now() as live from network_posts where handle=$1', [h]))[0] }));
  } else throw new Error('unknown command');
} finally {
  await client.end();
}
