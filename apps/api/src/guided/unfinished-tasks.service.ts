import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';

type Executor = Pick<Db, 'execute'>;

/** One workflow whose existing server-side draft state can be listed. Only counts and the last edit time leave the service: never names or content. */
export interface UnfinishedSource {
  workflow: 'survey' | 'loyalty_programme' | 'communication_campaign';
  /** Every key is required: the caller must hold ALL of them (the same keys the feature's own routes demand). */
  permissions: readonly string[];
  count: (db: Executor, businessId: string) => Promise<{ count: number; lastEditedAt: string | null }>;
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
];

export interface UnfinishedTask { workflow: UnfinishedSource['workflow']; count: number; lastEditedAt: string | null }

export class UnfinishedTasksService {
  constructor(private readonly db: Executor, private readonly sources: readonly UnfinishedSource[] = UNFINISHED_SOURCES) {}

  /** Lists only the sources the caller may already use, so a draft count is never visible to someone who cannot open the feature. */
  async list(businessId: string, permissions: ReadonlySet<string>): Promise<UnfinishedTask[]> {
    const allowed = this.sources.filter((s) => s.permissions.every((p) => permissions.has(p)));
    const rows = await Promise.all(allowed.map(async (s) => ({ workflow: s.workflow, ...(await s.count(this.db, businessId)) })));
    return rows.filter((r) => r.count > 0).sort((a, b) => (b.lastEditedAt ?? '').localeCompare(a.lastEditedAt ?? ''));
  }
}
