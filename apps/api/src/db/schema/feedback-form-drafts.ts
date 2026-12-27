import { index, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { businesses } from './businesses';
import { users } from './users';

/**
 * GUIDED-UX-01E (Owner decision D11): one server-side work-in-progress copy of a NEW feedback form per staff member and business, so the builder can be
 * resumed after a closed tab or on another device. It holds only what the owner typed into the builder (form name and question definitions, bounded by
 * `feedbackFormDraftSchema`); it holds no customer data, is not a form version, is never shown to customers and is removed when the form is published.
 * The live tables (`feedback_forms`, `feedback_form_versions`, `feedback_questions`) are untouched.
 */
export const feedbackFormDrafts = pgTable(
  'feedback_form_drafts',
  {
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    questions: jsonb('questions').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.businessId, table.userId] }),
    index('feedback_form_drafts_user_idx').on(table.userId),
  ],
);
