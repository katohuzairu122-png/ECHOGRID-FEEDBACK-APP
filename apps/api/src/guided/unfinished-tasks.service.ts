import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';

type Executor = Pick<Db, 'execute'>;

/** One workflow whose existing server-side draft state can be listed. Only counts and the last edit time leave the service: never names or content. */
export interface UnfinishedSource {
  workflow: 'survey' | 'loyalty_programme' | 'communication_campaign' | 'feedback_form';
  /** Every key is required: the caller must hold ALL of them (the same keys the feature's own routes demand). */
  permissions: readonly string[];
  /** `userId` is passed for sources whose drafts belong to one staff member (the caller's own drafts are counted, never a colleague's). */
  count: (db: Executor, businessId: string, userId?: string) => Promise<{ count: number; lastEditedAt: string | null }>;
}

const one = async (db: Executor, query: ReturnType<typeof sql>) => {
  const r = await db.execute(query);
  const row = r.rows[0] as { n: number; last: Date | string | null } | undefined;
  return { count: Number(row?.n ?? 0), lastEditedAt: row?.last ? new Date(row.last).toISOString() : null };
};

/** GUIDED-UX-01D phase 1: read-only, derived from the drafts that already exist. No table is written and no new copy of any draft is stored. */
export const UNFINISHED_SOURCES: readonly UnfinishedSource[] = [
  { workflow: 'survey', permissions: ['survey:view'], count: (db, id) => one(db, sql`SELECT count(*)::int AS n, max(updated_at) AS last FROM surveys WHERE business_id = ${id} AND owner_type = 'business' AND status = 'draft'`) },
  { workflow: 'loyalty_programme', permissions: ['loyalty:view'], count: (db, id) => one(db, sql`SELECT count(*)::int AS n, max(updated_at) AS last FROM loyalty_programs WHERE business_id = ${id} AND status = 'draft'`) },
  { workflow: 'communication_campaign', permissions: ['loyalty:accounts:view'], count: (db, id) => one(db, sql`SELECT count(*)::int AS n, max(created_at) AS last FROM communication_campaigns WHERE business_id = ${id} AND status = 'draft'`) },
  // GUIDED-UX-01E: the caller's OWN server draft of a new feedback form (table from migration 0210).
  { workflow: 'feedback_form', permissions: ['feedback:manage'], count: (db, id, userId) => (userId ? one(db, sql`SELECT count(*)::int AS n, max(updated_at) AS last FROM feedback_form_drafts WHERE business_id = ${id} AND user_id = ${userId}`) : Promise.resolve({ count: 0, lastEditedAt: null })) },
];

export interface UnfinishedTask { workflow: UnfinishedSource['workflow']; count: number; lastEditedAt: string | null }
export type ReminderAction = 'snooze' | 'dismiss';
/** A snoozed reminder returns after this long; a dismissed one returns only when the drafts are edited again. */
export const SNOOZE_HOURS = 72;
/** D5: a reminder lapses this many days after the last edit. Only the reminder row closes: the draft itself is never deleted and stays reachable from its own feature page. */
export const DRAFT_EXPIRY_DAYS = 30;
type ReminderRow = { workflow: UnfinishedSource['workflow']; snoozed_until: Date | string | null; dismissed_at: Date | string | null };
const ts = (v: Date | string | null) => (v ? new Date(v).getTime() : null);

/** GUIDED-UX-01D phase 2: a row is hidden while snoozed, or after a dismissal until a draft is edited later than the dismissal. */
export function isReminderVisible(task: UnfinishedTask, state: ReminderRow | undefined, now: Date): boolean {
  // An unknown edit time is never treated as expired: an unreadable date must not hide real work.
  if (task.lastEditedAt && now.getTime() - new Date(task.lastEditedAt).getTime() > DRAFT_EXPIRY_DAYS * 86_400_000) return false;
  if (!state) return true;
  const snoozed = ts(state.snoozed_until);
  if (snoozed !== null && snoozed > now.getTime()) return false;
  const dismissed = ts(state.dismissed_at);
  if (dismissed !== null) {
    const edited = task.lastEditedAt ? new Date(task.lastEditedAt).getTime() : null;
    if (edited === null || edited <= dismissed) return false;
  }
  return true;
}

export class UnfinishedTasksService {
  constructor(private readonly db: Executor, private readonly sources: readonly UnfinishedSource[] = UNFINISHED_SOURCES) {}

  private allowed(permissions: ReadonlySet<string>) {
    return this.sources.filter((s) => s.permissions.every((p) => permissions.has(p)));
  }

  /** Lists only the sources the caller may already use, so a draft count is never visible to someone who cannot open the feature. */
  async list(businessId: string, permissions: ReadonlySet<string>, userId?: string, now: Date = new Date()): Promise<UnfinishedTask[]> {
    const allowed = this.allowed(permissions);
    const [rows, states] = await Promise.all([
      // Sources are independent: one that cannot be read (for example a table whose migration is still pending) leaves its own row out, never the others.
      Promise.all(allowed.map(async (s) => ({ workflow: s.workflow, ...(await s.count(this.db, businessId, userId).catch(() => ({ count: 0, lastEditedAt: null }))) }))),
      userId
        ? this.db.execute(sql`SELECT workflow, snoozed_until, dismissed_at FROM guided_task_reminder_states WHERE user_id = ${userId} AND business_id = ${businessId}`)
        : Promise.resolve({ rows: [] as unknown[] }),
    ]);
    const byWorkflow = new Map((states.rows as ReminderRow[]).map((r) => [r.workflow, r]));
    return rows
      .filter((r) => r.count > 0 && isReminderVisible(r, byWorkflow.get(r.workflow), now))
      .sort((a, b) => (b.lastEditedAt ?? '').localeCompare(a.lastEditedAt ?? ''));
  }

  /** Records the caller's own snooze or dismissal. Only for a workflow the caller may already use; returns false (nothing written) otherwise. */
  async setReminder(userId: string, businessId: string, permissions: ReadonlySet<string>, workflow: UnfinishedSource['workflow'], action: ReminderAction, now: Date = new Date()): Promise<boolean> {
    if (!this.allowed(permissions).some((s) => s.workflow === workflow)) return false;
    const until = action === 'snooze' ? new Date(now.getTime() + SNOOZE_HOURS * 3_600_000) : null;
    const dismissedAt = action === 'dismiss' ? now : null;
    await this.db.execute(sql`INSERT INTO guided_task_reminder_states (user_id, business_id, workflow, snoozed_until, dismissed_at, updated_at)
      VALUES (${userId}, ${businessId}, ${workflow}, ${until}, ${dismissedAt}, now())
      ON CONFLICT (user_id, business_id, workflow) DO UPDATE SET
        snoozed_until = CASE WHEN ${action} = 'snooze' THEN EXCLUDED.snoozed_until ELSE guided_task_reminder_states.snoozed_until END,
        dismissed_at = CASE WHEN ${action} = 'dismiss' THEN EXCLUDED.dismissed_at ELSE guided_task_reminder_states.dismissed_at END,
        updated_at = now()`);
    return true;
  }
}
