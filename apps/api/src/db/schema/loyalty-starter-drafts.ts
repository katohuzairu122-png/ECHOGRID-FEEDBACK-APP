import { sql } from 'drizzle-orm';
import { check, foreignKey, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { businesses } from './businesses';
import { loyaltyPrograms } from './loyalty-programs';

/**
 * D12-MASTER-R01 (D): the exact unfinished stage and the programme-identity selections of a Tentaship Starter Loyalty set-up (migration 0212, NOT applied
 * anywhere). The programme (LP-03 draft) and the reward stay in their own tables; this row only remembers WHERE the merchant stopped and WHICH identity
 * choices (programme display name, three colours, optional business-owned logo asset id) were made, so a refused card-design control never loses them.
 * It holds no rule, balance or money field and never activates anything. Tenant tie: the programme must belong to the same business (composite
 * foreign key). At most one unfinished set-up per business (partial unique index), so a resume never creates a duplicate draft.
 */
export const STARTER_DRAFT_STEPS = ['earning', 'reward', 'identity', 'costs', 'preview', 'activate'] as const;
export type StarterDraftStep = (typeof STARTER_DRAFT_STEPS)[number];

export const loyaltyStarterDrafts = pgTable(
  'loyalty_starter_drafts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    programId: uuid('program_id').notNull(),
    rewardId: uuid('reward_id'),
    step: text('step').$type<StarterDraftStep>().notNull().default('earning'),
    identity: jsonb('identity').notNull().default(sql`'{}'::jsonb`),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    foreignKey({ columns: [t.programId, t.businessId], foreignColumns: [loyaltyPrograms.id, loyaltyPrograms.businessId], name: 'loyalty_starter_drafts_programme_business_fk' }).onDelete('restrict'),
    uniqueIndex('loyalty_starter_drafts_programme_uq').on(t.programId),
    uniqueIndex('loyalty_starter_drafts_one_open_per_business_uq').on(t.businessId).where(sql`${t.completedAt} IS NULL`),
    index('loyalty_starter_drafts_business_idx').on(t.businessId),
    check('loyalty_starter_drafts_step_check', sql`${t.step} IN ('earning','reward','identity','costs','preview','activate')`),
  ],
);
