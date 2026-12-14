import { pgTable, uuid, text, integer, timestamp, uniqueIndex, check, foreignKey } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { networkPostRevisions } from './network-posts';
import { networkOfficialMedia } from './network-official-media';
import { networkOfficialAttachments } from './network-official-attachments';

/** Durable input reservations and job state. The existing attachment ledger remains the sole publication source. */
export const networkOfficialMediaJobs = pgTable('network_official_media_jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  revisionId: uuid('revision_id').notNull(),
  inputId: uuid('input_id').notNull(),
  state: text('state').notNull().default('VALIDATING'),
  attempts: integer('attempts').notNull().default(0),
  leaseId: uuid('lease_id'),
  leaseUntil: timestamp('lease_until',{withTimezone:true}),
  uploadedAt: timestamp('uploaded_at',{withTimezone:true}),
  attachmentId: uuid('attachment_id'),
  errorCode: text('error_code'),
  cancelledAt: timestamp('cancelled_at',{withTimezone:true}),
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
  updatedAt: timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
}, t => [
  foreignKey({name:'official_media_job_revision_fk',columns:[t.revisionId],foreignColumns:[networkPostRevisions.id]}).onDelete('restrict'),
  foreignKey({name:'official_media_job_input_fk',columns:[t.inputId],foreignColumns:[networkOfficialMedia.id]}).onDelete('restrict'),
  foreignKey({name:'official_media_job_attachment_fk',columns:[t.attachmentId],foreignColumns:[networkOfficialAttachments.id]}).onDelete('restrict'),
  uniqueIndex('official_media_job_selected_uq').on(t.revisionId).where(sql`${t.cancelledAt} IS NULL`),
  check('official_media_job_state_check',sql`${t.state} IN ('VALIDATING','UPLOADED','PROCESSING','MODERATION_PENDING','READY','REJECTED','FAILED')`),
  check('official_media_job_attempt_check',sql`${t.attempts} BETWEEN 0 AND 3`),
  check('official_media_job_lease_check',sql`(${t.state} IN ('PROCESSING','MODERATION_PENDING') AND ${t.leaseId} IS NOT NULL AND ${t.leaseUntil} IS NOT NULL) OR (${t.state} NOT IN ('PROCESSING','MODERATION_PENDING') AND ${t.leaseId} IS NULL AND ${t.leaseUntil} IS NULL)`),
  check('official_media_job_result_check',sql`(${t.state} = 'READY') = (${t.attachmentId} IS NOT NULL)`),
  check('official_media_job_error_check',sql`(${t.state} IN ('REJECTED','FAILED')) = (${t.errorCode} IS NOT NULL)`),
]);
