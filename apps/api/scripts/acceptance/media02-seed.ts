/**
 * MEDIA-02 local acceptance helper. DISPOSABLE LOCAL DATABASE ONLY (refuses any DATABASE_URL that is not localhost). Prepares role fixtures that a browser
 * journey cannot create through the UI quickly. It NEVER designates anything on a shared database; it is a local test fixture only.
 *   tsx scripts/acceptance/media02-seed.ts create-platform-user <email> <role>  new active staff account, password a-strong-test-password
 *   tsx scripts/acceptance/media02-seed.ts platform-user <email> <role>        existing user -> platform role (admin|support|billing)
 *   tsx scripts/acceptance/media02-seed.ts designate-owner <email>             local owner designation row
 *   tsx scripts/acceptance/media02-seed.ts delegate <ownerEmail> <email> <scope,scope>
 *   tsx scripts/acceptance/media02-seed.ts revoke <ownerEmail> <email>
 *   tsx scripts/acceptance/media02-seed.ts customer-profile <name>             -> {"customerId","token"} with a discoverable Community profile
 *   tsx scripts/acceptance/media02-seed.ts customer-bare                       -> a verified customer with NO Community profile
 */
import { Client } from 'pg';
import { readFileSync } from 'node:fs';
import { buildDb } from '../../src/db/client';
import { NetworkPublishingAccessService } from '../../src/network/network-publishing-access.service';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { createRepositories } from '../../src/repositories';
import { pbkdf2Hash } from '../../src/auth/password';
import { signCustomerAccessToken } from '../../src/customer-auth/customer-jwt';

const url = process.env.DATABASE_URL ?? '';
if (!/^postgres(ql)?:\/\/[^/]*(localhost|127\.0\.0\.1)/.test(url)) throw new Error('Refusing to run: DATABASE_URL must be a local disposable database.');
const [cmd, a, b, c] = process.argv.slice(2);
const devVar = (name: string) => readFileSync(new URL('../../.dev.vars', import.meta.url).pathname, 'utf8').split('\n').find((l) => l.startsWith(`${name}=`))!.slice(name.length + 1).trim();
const client = new Client({ connectionString: url });
await client.connect();
const q = async (text: string, v: unknown[] = []) => (await client.query(text, v)).rows;
const uid = async (email: string) => (await q('select id from users where email=$1', [email]))[0].id as string;
try {
  if (cmd === 'create-platform-user') {
    const user = await createRepositories(buildDb(client)).users.create({ email: a!, fullName: `Fixture ${b}`, passwordHash: await pbkdf2Hash('a-strong-test-password', 1000), status: 'active' });
    await q('update users set platform_role=$2, email_verified_at=now() where id=$1', [user.id, b]);
    console.log(JSON.stringify({ ok: true }));
  } else if (cmd === 'platform-user') {
    await q('update users set platform_role=$2 where email=$1', [a, b]);
    console.log(JSON.stringify({ ok: true }));
  } else if (cmd === 'designate-owner') {
    await q("update platform_owner_designations set ended_at = now(), ended_reference = 'local-acceptance-reset' where ended_at is null");
    await q("insert into platform_owner_designations(user_id, designation_reference) values ($1, 'local-acceptance-fixture')", [await uid(a!)]);
    console.log(JSON.stringify({ ok: true }));
  } else if (cmd === 'delegate') {
    const access = new NetworkPublishingAccessService(buildDb(client) as never);
    const d = await access.grant(await uid(a!), { email: b!, scopes: c!.split(',') as never });
    console.log(JSON.stringify({ ok: true, id: d.id }));
  } else if (cmd === 'revoke') {
    const access = new NetworkPublishingAccessService(buildDb(client) as never);
    const id = (await q("select d.id from network_publishing_delegations d join users u on u.id=d.grantee_user_id where u.email=$1 and d.status in ('active','suspended') limit 1", [b]))[0].id as string;
    await access.revoke(id, await uid(a!), 'local_acceptance');
    console.log(JSON.stringify({ ok: true }));
  } else if (cmd === 'customer-profile' || cmd === 'customer-bare') {
    const id = (await q(`insert into customers (status, phone, phone_verified_at, full_name, email) values ('active', $1, now(), 'Acceptance Customer', $2) returning id`, [`+4477009${Math.floor(10000 + Math.random() * 89999)}`, `m02-cust-${Date.now()}@example.test`]))[0].id as string;
    if (cmd === 'customer-profile') await new CommunityProfilesService(buildDb(client) as never).upsertOwn(id, { displayName: a ?? 'Amina K', discoverable: true });
    console.log(JSON.stringify({ customerId: id, token: await signCustomerAccessToken(id, devVar('CUSTOMER_JWT_SECRET')) }));
  } else throw new Error('unknown command');
} finally {
  await client.end();
}
