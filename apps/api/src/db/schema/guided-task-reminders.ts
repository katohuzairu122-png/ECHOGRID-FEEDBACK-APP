import { sql } from 'drizzle-orm';
import { check, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { businesses } from './businesses';
import { users } from './users';

/**
 * GUIDED-UX-01D phase 2 (design: docs/architecture/builds/TENTASHIP/GUIDED-UX-01A/DRAFTS_AND_REMINDERS_DESIGN.md).
 * One in-app reminder preference per staff member, business and workflow: snooze (hide the row until a time) or dismiss (hide it until the
 * drafts are edited again). It stores NO draft content, name or id, only the three workflow keys and two timestamps. Absence of a row means the
 * reminder is visible. The drafts themselves stay in their own tables.
 */
export const GUIDED_REMINDER_WORKFLOWS = ['survey', 'loyalty_programme', 'communication_campaign', 'feedback_form'] as const;
export type GuidedReminderWorkflow = (typeof GUIDED_REMINDER_WORKFLOWS)[number];

export const guidedTaskReminderStates = pgTable(
  'guided_task_reminder_states',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
    workflow: text('workflow').$type<GuidedReminderWorkflow>().notNull(),
    snoozedUntil: timestamp('snoozed_until', { withTimezone: true }),
    dismissedAt: timestamp('dismissed_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.businessId, table.workflow] }),
    index('guided_task_reminder_states_business_idx').on(table.businessId),
    check('guided_task_reminder_states_workflow_check', sql`${table.workflow} in ('survey','loyalty_programme','communication_campaign','feedback_form')`),
  ],
);
