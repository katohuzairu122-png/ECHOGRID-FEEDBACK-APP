import { pgTable, uuid, text, integer, timestamp, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users';
import { networkPostRevisions } from './network-posts';

/** MEDIA-04BD: private quarantine metadata, not an attachment or publication decision.
 * Only the exact author, draft revision, text digest and prepared-byte checksum identify an object.
 * Runtime access remains denied pending a separately reviewed grant and quota/retention policy.
 */
export const networkOfficialMedia = pgTable('network_official_media', {
  id: uuid('id').primaryKey().defaultRandom(),
  revisionId: uuid('revision_id').notNull().references(() => networkPostRevisions.id, { onDelete: 'restrict' }),
  authorUserId: uuid('author_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  contentDigest: text('content_digest').notNull(),
  checksum: text('checksum').notNull(),
  contentType: text('content_type').notNull(),
  byteSize: integer('byte_size').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('network_official_media_scope_uq').on(t.revisionId, t.authorUserId, t.contentDigest, t.checksum),
  check('network_official_media_digest_check', sql`${t.contentDigest} ~ '^[0-9a-f]{64}$' AND ${t.checksum} ~ '^[0-9a-f]{64}$'`),
  check('network_official_media_type_size_check', sql`(${t.contentType} IN ('image/png','image/jpeg','image/webp') AND ${t.byteSize} BETWEEN 1 AND 3145728) OR (${t.contentType} = 'video/mp4' AND ${t.byteSize} BETWEEN 1 AND 5242880)`),
]);
