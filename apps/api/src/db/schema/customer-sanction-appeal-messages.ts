import { pgTable, uuid, text, timestamp, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { customerSanctionAppeals } from './customer-sanction-appeals';
import { users } from './users';

export const APPEAL_MESSAGE_AUTHORS = ['customer', 'staff'] as const;
export type AppealMessageAuthor = (typeof APPEAL_MESSAGE_AUTHORS)[number];

/**
 * MASTER-03E: correspondence on one sanction appeal, between the appealing customer and a platform administrator. Append-only (the runtime role holds
 * INSERT and SELECT only). It is the only message channel open to a suspended or banned customer, and it exists only inside an appeal.
 */
export const appealMessages = pgTable(
  'appeal_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    appealId: uuid('appeal_id').notNull().references(() => customerSanctionAppeals.id, { onDelete: 'restrict' }),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    author: text('author').$type<AppealMessageAuthor>().notNull(),
    staffUserId: uuid('staff_user_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('csam_appeal_idx').on(t.appealId, t.createdAt, t.id),
    check('csam_author_check', sql`${t.author} IN ('customer','staff')`),
    check('csam_body_check', sql`char_length(btrim(${t.body})) BETWEEN 1 AND 1000`),
  ],
);
