import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { NETWORK_REASON_CODES } from '../db/schema/network-posts';
import { REPORT_NOTE_MAX } from '../db/schema/community-reports';
import { commentVisibleTo, customerPostVisibleTo } from './community-visibility';

type Executor = Pick<Database, 'execute'>;
const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const NOT_FOUND = () => new AppError('Not found.', 404, 'COMMUNITY_NOT_FOUND');

export const reportSchema = z
  .object({
    kind: z.enum(['post', 'comment']),
    handle: z.string().regex(HANDLE),
    reasonCode: z.enum(NETWORK_REASON_CODES),
    note: z.string().trim().max(REPORT_NOTE_MAX).optional(),
  })
  .strict();
export const resolutionSchema = z.object({ action: z.enum(['remove', 'dismiss']) }).strict();

/**
 * COM-LIVE-08 reporting and moderation. A customer can report only content they can currently see (generic 404 otherwise), never their own,
 * and a repeat report of the same subject while one is open is a harmless no-op. A moderator sees open reports with the reported text and a
 * report count; resolving with `remove` takes the content down and closes every open report on it, `dismiss` closes just that report.
 */
export class CommunityReportsService {
  constructor(private readonly db: Executor) {}

  async report(reporterId: string, input: z.infer<typeof reportSchema>): Promise<{ reported: true }> {
    const p = reportSchema.parse(input);
    if (p.kind === 'post') {
      const r = await this.db.execute(sql`
        select cp.id, cp.author_customer_id from community_customer_posts cp where cp.handle = ${p.handle} and ${customerPostVisibleTo(reporterId, 'cp')}`);
      const row = r.rows[0] as { id: string; author_customer_id: string } | undefined;
      if (!row) throw NOT_FOUND();
      if (row.author_customer_id === reporterId) throw new AppError('You cannot report your own content.', 400, 'COMMUNITY_SELF_REPORT');
      await this.db.execute(sql`
        insert into community_content_reports (reporter_customer_id, post_id, reason_code, note)
        values (${reporterId}::uuid, ${row.id}::uuid, ${p.reasonCode}, ${p.note ?? null}) on conflict do nothing`);
    } else {
      const r = await this.db.execute(sql`
        select cm.id, cm.author_customer_id from community_customer_post_comments cm
          join community_customer_posts cp on cp.id = cm.post_id
         where cm.handle = ${p.handle} and ${commentVisibleTo(reporterId, 'cm')} and ${customerPostVisibleTo(reporterId, 'cp')}`);
      const row = r.rows[0] as { id: string; author_customer_id: string } | undefined;
      if (!row) throw NOT_FOUND();
      if (row.author_customer_id === reporterId) throw new AppError('You cannot report your own content.', 400, 'COMMUNITY_SELF_REPORT');
      await this.db.execute(sql`
        insert into community_content_reports (reporter_customer_id, comment_id, reason_code, note)
        values (${reporterId}::uuid, ${row.id}::uuid, ${p.reasonCode}, ${p.note ?? null}) on conflict do nothing`);
    }
    return { reported: true };
  }

  /** Open reports, oldest first, one row per report with the reported text. No reporter contact data; the author is never told who reported. */
  async queue(limit = 25) {
    const r = await this.db.execute(sql`
      select rp.id as report_id, rp.reason_code, rp.note, rp.created_at,
             case when rp.post_id is not null then 'post' else 'comment' end as kind,
             coalesce(cp.handle, cm.handle) as handle,
             coalesce(cr.body, cm.body) as body,
             coalesce(cp.author_customer_id, cm.author_customer_id) as author_id,
             (select count(*)::int from community_content_reports o where o.status = 'open'
                and ((rp.post_id is not null and o.post_id = rp.post_id) or (rp.comment_id is not null and o.comment_id = rp.comment_id))) as open_reports
        from community_content_reports rp
        left join community_customer_posts cp on cp.id = rp.post_id
        left join community_customer_post_revisions cr on cr.id = cp.live_revision_id
        left join community_customer_post_comments cm on cm.id = rp.comment_id
       where rp.status = 'open' order by rp.created_at asc limit ${Math.min(Math.max(limit, 1), 100)}`);
    return r.rows;
  }

  async resolve(moderatorUserId: string, reportId: string, action: 'remove' | 'dismiss'): Promise<{ resolved: true; action: 'remove' | 'dismiss' }> {
    if (!z.string().uuid().safeParse(reportId).success) throw NOT_FOUND();
    const found = await this.db.execute(sql`select id, post_id, comment_id from community_content_reports where id = ${reportId}::uuid and status = 'open' for update`);
    const rep = found.rows[0] as { id: string; post_id: string | null; comment_id: string | null } | undefined;
    if (!rep) throw NOT_FOUND();
    if (action === 'dismiss') {
      await this.db.execute(sql`update community_content_reports set status = 'dismissed', resolution = 'no_action', resolved_by = ${moderatorUserId}::uuid, resolved_at = now() where id = ${rep.id}::uuid`);
      return { resolved: true, action };
    }
    if (rep.post_id) {
      await this.db.execute(sql`update community_customer_posts set state = 'removed', state_changed_at = now() where id = ${rep.post_id}::uuid and state in ('pending','published')`);
      await this.db.execute(sql`update community_content_reports set status = 'actioned', resolution = 'removed', resolved_by = ${moderatorUserId}::uuid, resolved_at = now() where post_id = ${rep.post_id}::uuid and status = 'open'`);
    } else if (rep.comment_id) {
      await this.db.execute(sql`update community_customer_post_comments set state = 'removed', state_changed_at = now() where id = ${rep.comment_id}::uuid and state = 'published'`);
      await this.db.execute(sql`update community_content_reports set status = 'actioned', resolution = 'removed', resolved_by = ${moderatorUserId}::uuid, resolved_at = now() where comment_id = ${rep.comment_id}::uuid and status = 'open'`);
    }
    return { resolved: true, action };
  }
}
