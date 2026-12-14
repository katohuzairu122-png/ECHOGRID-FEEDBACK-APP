import { pgTable, uuid, text, integer, timestamp, uniqueIndex, check, foreignKey } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { networkPostRevisions } from './network-posts';
import { networkOfficialMedia } from './network-official-media';

/** Screened output reservation. A reservation is not visible until its object is stored and
 * the exact revision is approved and live. Detached/failed reservations retain quota until
 * an independently approved retention process exists. */
export const networkOfficialAttachments = pgTable('network_official_attachments', {
  id: uuid('id').primaryKey().defaultRandom(),
  revisionId: uuid('revision_id').notNull(),
  inputId: uuid('input_id').notNull(),
  checksum: text('checksum').notNull(),
  contentType: text('content_type').notNull(),
  byteSize: integer('byte_size').notNull(),
  durationMs: integer('duration_ms'),
  policyVersion: text('policy_version').notNull(),
  storedAt: timestamp('stored_at', { withTimezone: true }),
  detachedAt: timestamp('detached_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  foreignKey({ name: 'official_attachment_revision_fk', columns: [t.revisionId], foreignColumns: [networkPostRevisions.id] }).onDelete('restrict'),
  foreignKey({ name: 'official_attachment_input_fk', columns: [t.inputId], foreignColumns: [networkOfficialMedia.id] }).onDelete('restrict'),
  uniqueIndex('network_official_attachments_selected_uq').on(t.revisionId).where(sql`${t.detachedAt} IS NULL`),
  check('network_official_attachments_hash_check', sql`${t.checksum} ~ '^[0-9a-f]{64}$'`),
  check('network_official_attachments_media_check', sql`(${t.contentType} IN ('image/png','image/jpeg','image/webp') AND ${t.byteSize} BETWEEN 1 AND 3145728 AND ${t.durationMs} IS NULL) OR (${t.contentType} = 'video/mp4' AND ${t.byteSize} BETWEEN 1 AND 5242880 AND ${t.durationMs} IS NOT NULL AND ${t.durationMs} BETWEEN 1 AND 10000)`),
  check('network_official_attachments_policy_check', sql`char_length(btrim(${t.policyVersion})) BETWEEN 1 AND 128`),
]);
