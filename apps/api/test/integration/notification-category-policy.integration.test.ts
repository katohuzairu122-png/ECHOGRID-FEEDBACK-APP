import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { customerNotificationCategories } from '../../src/db/schema/customer-notification-categories';
import { NotificationCategoryPolicy } from '../../src/notifications/notification-category-policy';

/** GCLAP-01E block E1 against a real, migrated disposable database: default OFF, explicit ON, required always allowed, unknown blocked, batch form. */
describe.skipIf(!process.env.DATABASE_URL)('NotificationCategoryPolicy (integration)', () => {
  let client: Client;
  let a: string;
  let b: string;
  const created: string[] = [];
  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    for (const _ of [0, 1]) {
      const { rows } = await client.query<{ id: string }>("INSERT INTO customers (phone, phone_verified_at) VALUES ('+1555' || lpad((random()*9999999)::int::text, 7, '0'), now()) RETURNING id");
      created.push(rows[0]!.id);
    }
    [a, b] = created as [string, string];
  });
  afterAll(async () => {
    await client.query('DELETE FROM customers WHERE id = ANY($1::uuid[])', [created]);
    await client.end();
  });

  it('is off by default, on only after an explicit row, and never gates required notifications', async () => {
    const db = buildDb(client);
    const policy = new NotificationCategoryPolicy(db);
    expect(await policy.allows(a, 'surveys')).toBe(false);
    expect((await policy.list(a)).every((c) => c.enabled === false)).toBe(true);
    await db.insert(customerNotificationCategories).values({ customerId: a, category: 'surveys', enabled: true });
    expect(await policy.allows(a, 'surveys')).toBe(true);
    expect(await policy.allows(b, 'surveys')).toBe(false);
    expect(await policy.allows(a, 'advertisements')).toBe(false);
    expect(await policy.allows(b, 'security_alerts')).toBe(true);
    expect(await policy.allows(b, 'transaction_confirmations')).toBe(true);
    expect(await policy.allows(a, 'made_up')).toBe(false);
    expect([...(await policy.customersAllowing([a, b], 'surveys'))]).toEqual([a]);
    expect([...(await policy.customersAllowing([a, b], 'security_alerts'))].sort()).toEqual([a, b].sort());
    expect((await policy.customersAllowing([], 'surveys')).size).toBe(0);
  });
});
