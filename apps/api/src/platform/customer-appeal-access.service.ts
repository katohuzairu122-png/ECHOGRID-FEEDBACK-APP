import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { createRepositories } from '../repositories';
import { AppError } from '../lib/errors';

/**
 * MASTER-03E: the restricted appeals surface for a suspended or banned customer. It offers exactly: the customer's own sanctions and appeals, appeal
 * submission (the existing service), correspondence on an appeal the customer owns, and sign-out. It grants nothing else; the ordinary customer
 * routes keep rejecting a non-active customer.
 */
export const appealMessageSchema = z.strictObject({ body: z.string().trim().min(1).max(1000) });
export const appealIdSchema = z.uuid();

/** A customer message is accepted only while the appeal is awaiting review, and at most this many per appeal (the channel is not a chat). */
export const MAX_CUSTOMER_APPEAL_MESSAGES = 10;

const missing = () => new AppError('Appeal not found.', 404, 'NOT_FOUND');

export type RestrictedCustomer = { id: string; status: 'suspended' | 'banned' };

/** The customer is restricted RIGHT NOW (re-read on every request). A reinstated customer's appeal token stops working and must use the ordinary sign-in. */
export async function requireRestrictedCustomer(db: Database, customerId: string): Promise<RestrictedCustomer> {
  const customer = await createRepositories(db).customers.findById(customerId);
  if (!customer || customer.isDeleted || (customer.status !== 'suspended' && customer.status !== 'banned')) {
    throw new AppError('Invalid or expired access token.', 401, 'UNAUTHENTICATED');
  }
  return { id: customer.id, status: customer.status };
}

export async function listAppealMessages(db: Database, customerId: string, appealId: string) {
  const id = appealIdSchema.safeParse(appealId);
  if (!id.success) throw missing();
  const own = await db.execute(sql`select 1 from customer_sanction_appeals where id = ${id.data}::uuid and customer_id = ${customerId}::uuid`);
  if (!own.rows.length) throw missing();
  const rows = await db.execute(sql`select id, author, body, created_at as "createdAt" from appeal_messages
    where appeal_id = ${id.data}::uuid and customer_id = ${customerId}::uuid order by created_at, id limit 200`);
  return rows.rows;
}

export async function postCustomerAppealMessage(db: Database, customerId: string, appealId: string, input: z.infer<typeof appealMessageSchema>) {
  const id = appealIdSchema.safeParse(appealId);
  if (!id.success) throw missing();
  const body = appealMessageSchema.parse(input);
  return db.transaction(async (tx) => {
    const appeal = await tx.execute(sql`select status from customer_sanction_appeals where id = ${id.data}::uuid and customer_id = ${customerId}::uuid for update`);
    if (!appeal.rows.length) throw missing();
    if ((appeal.rows[0] as { status: string }).status !== 'submitted') {
      throw new AppError('This appeal has been decided.', 409, 'APPEAL_ALREADY_DECIDED');
    }
    const count = await tx.execute(sql`select count(*)::int as n from appeal_messages where appeal_id = ${id.data}::uuid and author = 'customer'`);
    if (((count.rows[0] as { n: number }).n) >= MAX_CUSTOMER_APPEAL_MESSAGES) {
      throw new AppError('The message limit for this appeal has been reached.', 429, 'APPEAL_MESSAGE_LIMIT');
    }
    const inserted = await tx.execute(sql`insert into appeal_messages (appeal_id, customer_id, author, body)
      values (${id.data}::uuid, ${customerId}::uuid, 'customer', ${body.body}) returning id, author, body, created_at as "createdAt"`);
    const row = inserted.rows[0] as { id: string };
    await createRepositories(tx).auditLog.record({ actorUserId: null, action: 'customer.appeal_message_sent', entityType: 'customer_sanction_appeal', entityId: id.data, metadata: { messageId: row.id } });
    return inserted.rows[0];
  });
}

/** Staff reply. Platform administrators only (route-gated); allowed at any appeal stage so a decision can be explained. */
export async function postStaffAppealMessage(db: Database, appealId: string, staffUserId: string, input: z.infer<typeof appealMessageSchema>) {
  const body = appealMessageSchema.parse(input);
  return db.transaction(async (tx) => {
    const appeal = await tx.execute(sql`select customer_id as "customerId" from customer_sanction_appeals where id = ${appealId}::uuid for update`);
    if (!appeal.rows.length) throw missing();
    const customerId = (appeal.rows[0] as { customerId: string }).customerId;
    const inserted = await tx.execute(sql`insert into appeal_messages (appeal_id, customer_id, author, staff_user_id, body)
      values (${appealId}::uuid, ${customerId}::uuid, 'staff', ${staffUserId}::uuid, ${body.body}) returning id, author, body, created_at as "createdAt"`);
    const row = inserted.rows[0] as { id: string };
    await createRepositories(tx).auditLog.record({ actorUserId: staffUserId, action: 'customer.appeal_message_staff_reply', entityType: 'customer_sanction_appeal', entityId: appealId, metadata: { messageId: row.id } });
    return inserted.rows[0];
  });
}

export async function listAppealMessagesForStaff(db: Database, appealId: string) {
  const rows = await db.execute(sql`select id, author, body, created_at as "createdAt" from appeal_messages where appeal_id = ${appealId}::uuid order by created_at, id limit 200`);
  return rows.rows;
}
