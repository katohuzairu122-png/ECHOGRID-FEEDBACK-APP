import { sql } from 'drizzle-orm';
import type { Repositories as Repos } from '../../../src/repositories';


/**
 * MSG-D01: staff may only message a customer who is enrolled, has an active membership and an active `join_loyalty` consent.
 * Fixtures that exercise staff messaging enrol the customer the same way a real join does.
 */
export async function enrolContactable(
  repos: Repos,
  db: { execute: (q: ReturnType<typeof sql>) => Promise<unknown> },
  customerId: string,
  businessId: string,
): Promise<void> {
  await repos.loyaltyAccounts.create({ customerId, businessId });
  await db.execute(
    sql`INSERT INTO business_customer_memberships (customer_id, business_id, status) VALUES (${customerId}, ${businessId}, 'active') ON CONFLICT DO NOTHING`,
  );
  await repos.consentGrants.create({
    customerId,
    businessId,
    purpose: 'join_loyalty',
    scope: 'join',
    consentVersion: 'v1',
    idempotencyKey: `msg-fixture-${customerId}-${businessId}`,
  });
}
