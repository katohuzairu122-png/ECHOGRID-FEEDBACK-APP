import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { listCustomerDeviceSessions } from '../../src/customer-auth/customer-device-sessions.service';

/** GCLAP-01: the Devices and sessions list against a real, migrated disposable database. */
describe.skipIf(!process.env.DATABASE_URL)('customer device sessions (integration)', () => {
  let client: Client;
  const ids: string[] = [];
  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    for (const _ of [0, 1]) {
      const { rows } = await client.query<{ id: string }>("INSERT INTO customers (phone, phone_verified_at) VALUES ('+1555' || lpad((random()*9999999)::int::text, 7, '0'), now()) RETURNING id");
      ids.push(rows[0]!.id);
    }
  });
  afterAll(async () => {
    await client.query('DELETE FROM customers WHERE id = ANY($1::uuid[])', [ids]);
    await client.end();
  });

  it("lists only the caller's active sessions, newest first, with no network hint", async () => {
    const [mine, other] = ids as [string, string];
    const add = (cid: string, label: string, used: string, abs = "now() + interval '10 days'", revoked = false) => client.query(
      `INSERT INTO customer_sessions (customer_id, auth_method, device_label, source_hint, last_used_at, absolute_expires_at, idle_expires_at${revoked ? ', revoked_at, revoked_reason' : ''})
       VALUES ($1, 'password', $2, '10.0.0.9', $3, ${abs}, ${abs}${revoked ? ", now(), 'logout'" : ''})`, [cid, label, used]);
    await add(mine, 'Old phone', '2026-01-01T00:00:00Z');
    await add(mine, 'New laptop', '2026-02-01T00:00:00Z');
    await add(mine, 'Revoked', '2026-03-01T00:00:00Z', undefined, true);
    await add(mine, 'Expired', '2026-03-01T00:00:00Z', "now() - interval '1 day'");
    await add(other, 'Someone else', '2026-04-01T00:00:00Z');
    const list = await listCustomerDeviceSessions(buildDb(client), mine);
    expect(list.map((s) => s.deviceLabel)).toEqual(['New laptop', 'Old phone']);
    expect(JSON.stringify(list)).not.toContain('10.0.0.9');
    expect(Object.keys(list[0]!).sort()).toEqual(['authMethod', 'createdAt', 'deviceLabel', 'id', 'lastUsedAt']);
  });
});
