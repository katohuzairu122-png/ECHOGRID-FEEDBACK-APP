import { sql } from 'drizzle-orm';
import { AppError } from '../lib/errors';

/**
 * OPS-COR-01B. A published post can be edited for exactly 24 hours after its ORIGINAL publication. The deadline is computed from
 * `network_posts.published_at`, which is set once (the first time any revision goes live) and never moved by an edit, a
 * re-approval, an archive or a restore. Enforcement uses the database clock inside the same transaction that holds the post
 * row lock, so a direct API call after the deadline is refused whatever the browser shows.
 */
export const EDIT_WINDOW_HOURS = 24;
export const EDIT_WINDOW_MS = EDIT_WINDOW_HOURS * 60 * 60 * 1000;
export const EDIT_WINDOW_CLOSED_CODE = 'NETWORK_EDIT_WINDOW_CLOSED';

export type EditWindow = {
  /** True once any revision has been live; a post that was never published has no deadline. */
  everPublished: boolean;
  /** ISO deadline (original publication + 24 hours), or null for a never-published post. */
  editableUntil: string | null;
  open: boolean;
  /** Whole seconds left (0 when closed or never published). */
  remainingSeconds: number;
};

/** Pure, for display. The server's own enforcement is `assertEditWindowOpen`, which reads the database clock. */
export function editWindowFor(publishedAt: Date | string | null | undefined, now: Date = new Date()): EditWindow {
  if (!publishedAt) return { everPublished: false, editableUntil: null, open: true, remainingSeconds: 0 };
  const deadline = new Date(new Date(publishedAt).getTime() + EDIT_WINDOW_MS);
  const remaining = deadline.getTime() - now.getTime();
  return { everPublished: true, editableUntil: deadline.toISOString(), open: remaining > 0, remainingSeconds: Math.max(0, Math.floor(remaining / 1000)) };
}

type Executor = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: Array<Record<string, unknown>> }> };

/** Refuses with 409 NETWORK_EDIT_WINDOW_CLOSED when the post was published more than 24 hours ago (database clock). A never-published post is always editable. */
export async function assertEditWindowOpen(tx: Executor, postId: string): Promise<void> {
  const result = await tx.execute(sql`select (published_at is null or now() < published_at + make_interval(hours => ${EDIT_WINDOW_HOURS})) as open from network_posts where id = ${postId}`);
  if (result.rows[0]?.open !== true) {
    throw new AppError('The 24-hour editing period for this post has ended. It can no longer be edited.', 409, EDIT_WINDOW_CLOSED_CODE);
  }
}
