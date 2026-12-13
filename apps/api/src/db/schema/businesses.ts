import { pgTable, uuid, text, check, index, timestamp } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { auditColumns, softDeleteColumns } from './_shared';
import { businessCategories } from './business-categories';

/**
 * A tenant. Every other tenant-owned table hangs off businessId, directly or
 * (for branch-scoped data) via branches.businessId.
 */
export const businesses = pgTable(
  'businesses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    legalName: text('legal_name'),
    industry: text('industry'),
    categoryId: uuid('category_id').references(() => businessCategories.id, { onDelete: 'restrict' }),
    // BCP-47 language tag, ISO 4217 currency, IANA timezone -- app-layer
    // defaults for new branches/customers. Never assumed elsewhere.
    defaultLocale: text('default_locale').notNull().default('en'),
    defaultCurrency: text('default_currency').notNull().default('USD'),
    defaultTimezone: text('default_timezone').notNull().default('UTC'),
    status: text('status').notNull().default('active'),
    /** CASHIER-AUTH-02A (D-3): public, owner-rotatable cashier sign-in code. NOT an authorization secret. NULL until first used. */
    cashierCode: text('cashier_code').unique(),
    cashierCodeRotatedAt: timestamp('cashier_code_rotated_at', { withTimezone: true }),
    ...auditColumns,
    ...softDeleteColumns,
  },
  (table) => [
    check('businesses_cashier_code_check', sql`${table.cashierCode} IS NULL OR ${table.cashierCode} ~ '^[A-HJ-NP-Z2-9]{10}$'`),
    check(
      'businesses_status_check',
      sql`${table.status} IN ('active', 'suspended', 'archived')`,
    ),
    // Restricts default_locale to languages the platform actually has
    // registered for storage in INTENDED_UI_LOCALES. API settings writes
    // separately require active release authorization. Legal, content and
    // business-profile language domains are intentionally not expanded.
    // defaultCurrency/defaultTimezone deliberately have NO matching CHECK:
    // they only feed Intl formatting (which handles any real-world value),
    // not UI string lookup, so constraining them would be an arbitrary
    // limit rather than a reflection of what the platform supports. Keep
    // this constraint's value list in lockstep with INTENDED_UI_LOCALES --
    // it is enforced independently at the DB layer for defense in depth.
    index('businesses_category_id_idx').on(table.categoryId),
    check(
      'businesses_default_locale_check',
      sql`${table.defaultLocale} IN ('en', 'es', 'fr', 'ar', 'hi', 'ur', 'fil', 'bn', 'sw', 'lg', 'tr', 'de', 'pt', 'ru', 'id', 'zh-Hans')`,
    ),
  ],
);
