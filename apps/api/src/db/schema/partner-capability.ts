import { pgTable, uuid, text, timestamp, check, uniqueIndex, index, foreignKey } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { users } from './users';

export const PARTNER_CAPABILITIES = ['settlement','acquisition'] as const;
export type PartnerCapability = typeof PARTNER_CAPABILITIES[number];
export type PartnerCapabilityState = 'pending'|'active'|'rejected'|'suspended'|'withdrawn';

/** Separate participation terms, not an amendment of PC-ECON/1.
 * Only an authorized operator may publish a reviewed version. Ships empty. */
export const partnerCapabilityTerms = pgTable('partner_capability_terms', {
  version: text('version').primaryKey(),
  termsText: text('terms_text').notNull(),
  termsDigest: text('terms_digest').notNull(),
  authorizationDigest: text('authorization_digest').notNull(),
  effectiveAt: timestamp('effective_at',{withTimezone:true}).notNull(),
  retiredAt: timestamp('retired_at',{withTimezone:true}),
}, t=>[
  check('partner_cap_terms_digest_check',sql`${t.termsDigest} ~ '^[a-f0-9]{64}$' AND ${t.authorizationDigest} ~ '^[a-f0-9]{64}$'`),
  check('partner_cap_terms_text_check',sql`char_length(btrim(${t.termsText})) BETWEEN 1 AND 100000`),
  check('partner_cap_terms_version_check',sql`${t.version} ~ '^PCA-[A-Za-z0-9._-]{1,59}$'`),
  check('partner_cap_terms_dates_check',sql`${t.retiredAt} IS NULL OR ${t.retiredAt} >= ${t.effectiveAt}`),
  uniqueIndex('partner_cap_terms_current_uq').on(sql`(1)`).where(sql`${t.retiredAt} IS NULL`),
]);

/** One consented application per business/capability/live lifecycle.
 * Continuity Partner is derived from two independent active capabilities.
 * This does not confer legacy settlement, credit or billing authority. */
export const partnerCapabilityApplications = pgTable('partner_capability_applications', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(()=>businesses.id,{onDelete:'restrict'}),
  capability: text('capability').$type<PartnerCapability>().notNull(),
  termsVersion: text('terms_version').notNull(),
  termsDigest: text('terms_digest').notNull(),
  acceptedBy: uuid('accepted_by').notNull().references(()=>users.id,{onDelete:'restrict'}),
  acceptedAt: timestamp('accepted_at',{withTimezone:true}).notNull().defaultNow(),
  status: text('status').$type<PartnerCapabilityState>().notNull().default('pending'),
  updatedAt: timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
  updatedBy: uuid('updated_by').notNull().references(()=>users.id,{onDelete:'restrict'}),
},t=>[
  foreignKey({name:'partner_cap_app_terms_fk',columns:[t.termsVersion],foreignColumns:[partnerCapabilityTerms.version]}).onDelete('restrict'),
  check('partner_cap_app_capability_check',sql`${t.capability} IN ('settlement','acquisition')`),
  check('partner_cap_app_status_check',sql`${t.status} IN ('pending','active','rejected','suspended','withdrawn')`),
  check('partner_cap_app_digest_check',sql`${t.termsDigest} ~ '^[a-f0-9]{64}$'`),
  check('partner_cap_app_dates_check',sql`${t.updatedAt} >= ${t.acceptedAt}`),
  uniqueIndex('partner_cap_app_live_uq').on(t.businessId,t.capability).where(sql`${t.status} IN ('pending','active','suspended')`),
  index('partner_cap_app_business_idx').on(t.businessId,t.acceptedAt),
]);
