import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { customers } from './customers';
import { businesses } from './businesses';
import { businessCategories } from './business-categories';
import { users } from './users';

/**
 * Redesigned Tentaship Shuffle (TSH-OD-02): non-prize business discovery. These tables are NEW and independent of the retired prize-era `shuffle_*` tables;
 * nothing here references an entry, invitation, selection, allocation or `shuffle_drop_allocations`. Every row about a customer is deleted with the customer
 * (ON DELETE CASCADE) and is included in the privacy export.
 */
export const DISCOVERY_MODES = ['business', 'local', 'interest', 'network', 'b2b'] as const;
export type DiscoveryMode = (typeof DISCOVERY_MODES)[number];

/** TSH-D04: voluntarily selected geography. Country, city, optional region. No coordinates, no street address, no GPS. */
export const discoveryCustomerPreferences = pgTable('discovery_customer_preferences', {
  customerId: uuid('customer_id').primaryKey().references(() => customers.id, { onDelete: 'cascade' }),
  countryCode: text('country_code'),
  city: text('city'),
  region: text('region'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('discovery_customer_preferences_country_format', sql`${t.countryCode} IS NULL OR ${t.countryCode} ~ '^[A-Z]{2}$'`),
  check('discovery_customer_preferences_city_needs_country', sql`${t.city} IS NULL OR ${t.countryCode} IS NOT NULL`),
  check('discovery_customer_preferences_region_needs_country', sql`${t.region} IS NULL OR ${t.countryCode} IS NOT NULL`),
  check('discovery_customer_preferences_text_length', sql`(${t.city} IS NULL OR char_length(${t.city}) BETWEEN 1 AND 80) AND (${t.region} IS NULL OR char_length(${t.region}) BETWEEN 1 AND 80)`),
]);

/** TSH-D05: voluntarily selected interests, taken from the authoritative business category catalogue. */
export const discoveryCustomerInterests = pgTable('discovery_customer_interests', {
  customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
  categoryId: uuid('category_id').notNull().references(() => businessCategories.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.customerId, t.categoryId] }),
  index('discovery_customer_interests_category_idx').on(t.categoryId),
]);

export const DISCOVERY_PARTICIPATION_STATUSES = ['participating', 'withdrawn'] as const;
export type DiscoveryParticipationStatus = (typeof DISCOVERY_PARTICIPATION_STATUSES)[number];

/** R02 / TSH-D08: a business is discoverable only after it explicitly opts in; it can withdraw at any time. */
export const discoveryBusinessParticipation = pgTable('discovery_business_participation', {
  businessId: uuid('business_id').primaryKey().references(() => businesses.id, { onDelete: 'restrict' }),
  status: text('status').$type<DiscoveryParticipationStatus>().notNull(),
  /** The disclosure text version the business saw when it opted in (a label only; the legal wording is the Owner's). */
  disclosureVersion: text('disclosure_version').notNull(),
  consentedAt: timestamp('consented_at', { withTimezone: true }).notNull().defaultNow(),
  consentedBy: uuid('consented_by').references(() => users.id, { onDelete: 'restrict' }),
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  withdrawnBy: uuid('withdrawn_by').references(() => users.id, { onDelete: 'restrict' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('discovery_business_participation_status', sql`${t.status} IN ('participating','withdrawn')`),
  check('discovery_business_participation_withdrawn_fields', sql`(${t.status} = 'withdrawn') = (${t.withdrawnAt} IS NOT NULL)`),
  check('discovery_business_participation_disclosure_format', sql`${t.disclosureVersion} ~ '^[a-z0-9._-]{3,64}$'`),
  index('discovery_business_participation_status_idx').on(t.status),
]);

/**
 * R03 / R08: one row per business shown to a customer. Drives the transparent exposure rotation (recent exposure lowers the next score) and the aggregated,
 * thresholded business analytics. Purged after the retention window. A customer's rows are deleted with the customer.
 */
export const discoveryExposures = pgTable('discovery_exposures', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  mode: text('mode').$type<DiscoveryMode>().notNull(),
  position: integer('position').notNull(),
  shownAt: timestamp('shown_at', { withTimezone: true }).notNull().defaultNow(),
  openedAt: timestamp('opened_at', { withTimezone: true }),
}, (t) => [
  index('discovery_exposures_customer_shown_idx').on(t.customerId, t.shownAt),
  index('discovery_exposures_business_shown_idx').on(t.businessId, t.shownAt),
  check('discovery_exposures_mode', sql`${t.mode} IN ('business','local','interest','network','b2b')`),
  check('discovery_exposures_position', sql`${t.position} BETWEEN 0 AND 99`),
]);
