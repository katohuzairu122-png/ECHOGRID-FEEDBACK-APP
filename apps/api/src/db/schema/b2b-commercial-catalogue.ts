import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { businessAssets } from './business-assets';
import { businessPublicProfiles } from './business-profiles';
import { users } from './users';

export const COMMERCIAL_CLASSIFICATIONS = ['supplier', 'buyer', 'manufacturer', 'distributor', 'service_provider'] as const;
export const COMMERCIAL_LISTING_KINDS = [
  'product_sold', 'service_offered', 'raw_material_supplied', 'finished_good_supplied',
  'material_required', 'product_required', 'procurement_opportunity', 'wholesale_service', 'distribution_service',
] as const;

/** BDPN is the identity owner. This table only adds tenant-controlled settings to that identity. */
export const b2bCommercialProfiles = pgTable('b2b_commercial_profiles', {
  businessId: uuid('business_id').primaryKey().references(() => businessPublicProfiles.businessId, { onDelete: 'restrict' }),
  discoverable: boolean('discoverable').notNull().default(false),
  classifications: text('classifications').array().notNull().default(sql`'{}'::text[]`),
  version: integer('version').notNull().default(1),
  updatedBy: uuid('updated_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('b2b_commercial_profiles_classifications_check', sql`${t.classifications} <@ ARRAY['supplier','buyer','manufacturer','distributor','service_provider']::text[] AND cardinality(${t.classifications}) <= 5`),
  check('b2b_commercial_profiles_version_check', sql`${t.version} > 0`),
]);

export const b2bCommercialListings = pgTable('b2b_commercial_listings', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => b2bCommercialProfiles.businessId, { onDelete: 'restrict' }),
  kind: text('kind').$type<(typeof COMMERCIAL_LISTING_KINDS)[number]>().notNull(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  unit: text('unit'),
  availability: text('availability').$type<'available' | 'limited' | 'on_request' | 'unavailable'>().notNull(),
  coverage: text('coverage'),
  imageAssetId: uuid('image_asset_id').references(() => businessAssets.id, { onDelete: 'restrict' }),
  status: text('status').$type<'draft' | 'pending' | 'published' | 'rejected' | 'withdrawn' | 'archived'>().notNull().default('draft'),
  version: integer('version').notNull().default(1),
  createdBy: uuid('created_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
}, (t) => [
  index('b2b_commercial_listings_business_state_idx').on(t.businessId, t.status, t.updatedAt),
  index('b2b_commercial_listings_published_kind_idx').on(t.kind, t.publishedAt, t.id).where(sql`${t.status} = 'published'`),
  check('b2b_commercial_listings_kind_check', sql`${t.kind} IN ('product_sold','service_offered','raw_material_supplied','finished_good_supplied','material_required','product_required','procurement_opportunity','wholesale_service','distribution_service')`),
  check('b2b_commercial_listings_status_check', sql`${t.status} IN ('draft','pending','published','rejected','withdrawn','archived')`),
  check('b2b_commercial_listings_availability_check', sql`${t.availability} IN ('available','limited','on_request','unavailable')`),
  check('b2b_commercial_listings_name_check', sql`char_length(btrim(${t.name})) BETWEEN 1 AND 120`),
  check('b2b_commercial_listings_description_check', sql`char_length(btrim(${t.description})) BETWEEN 1 AND 2000`),
  check('b2b_commercial_listings_unit_check', sql`${t.unit} IS NULL OR char_length(btrim(${t.unit})) BETWEEN 1 AND 60`),
  check('b2b_commercial_listings_coverage_check', sql`${t.coverage} IS NULL OR char_length(btrim(${t.coverage})) BETWEEN 1 AND 160`),
  check('b2b_commercial_listings_version_check', sql`${t.version} > 0`),
  check('b2b_commercial_listings_publication_check', sql`(${t.status} = 'published') = (${t.publishedAt} IS NOT NULL)`),
]);

/** Only explicitly published values are stored here; account contacts are never reused. */
export const b2bCommercialContacts = pgTable('b2b_commercial_contacts', {
  businessId: uuid('business_id').primaryKey().references(() => b2bCommercialProfiles.businessId, { onDelete: 'restrict' }),
  telephone: text('telephone'),
  email: text('email'),
  whatsapp: text('whatsapp'),
  website: text('website'),
  address: text('address'),
  version: integer('version').notNull().default(1),
  publishedBy: uuid('published_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('b2b_commercial_contacts_telephone_check', sql`${t.telephone} IS NULL OR ${t.telephone} ~ '^[+][1-9][0-9]{6,14}$'`),
  check('b2b_commercial_contacts_whatsapp_check', sql`${t.whatsapp} IS NULL OR ${t.whatsapp} ~ '^[+][1-9][0-9]{6,14}$'`),
  check('b2b_commercial_contacts_email_length', sql`${t.email} IS NULL OR char_length(${t.email}) BETWEEN 3 AND 254`),
  check('b2b_commercial_contacts_website_check', sql`${t.website} IS NULL OR (char_length(${t.website}) <= 1000 AND ${t.website} LIKE 'https://%')`),
  check('b2b_commercial_contacts_address_check', sql`${t.address} IS NULL OR char_length(btrim(${t.address})) BETWEEN 1 AND 250`),
  check('b2b_commercial_contacts_version_check', sql`${t.version} > 0`),
]);
