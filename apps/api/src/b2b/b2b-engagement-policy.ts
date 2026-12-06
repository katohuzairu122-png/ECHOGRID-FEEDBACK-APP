import { and, eq, or } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import type { Database } from '../db/client';
import { b2bCommercialBlocks } from '../db/schema';
import { AppError } from '../lib/errors';

export const inquiriesEnabled = (env: Pick<Bindings, 'B2B_INQUIRIES_ENABLED'>) => env.B2B_INQUIRIES_ENABLED === 'true';

export async function requireNotCommerciallyBlocked(db: Pick<Database, 'select'>, me: string, peer: string) {
  const [row] = await db.select({ id: b2bCommercialBlocks.blockedBusinessId }).from(b2bCommercialBlocks)
    .where(or(
      and(eq(b2bCommercialBlocks.blockerBusinessId, me), eq(b2bCommercialBlocks.blockedBusinessId, peer)),
      and(eq(b2bCommercialBlocks.blockerBusinessId, peer), eq(b2bCommercialBlocks.blockedBusinessId, me)),
    )).limit(1);
  if (row) throw new AppError('Private engagement is unavailable for this business.', 404, 'B2B_NOT_FOUND');
}
