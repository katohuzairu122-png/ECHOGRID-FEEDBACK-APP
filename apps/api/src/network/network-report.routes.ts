import { BUSINESS_POST_REPORT_REASONS, NETWORK_DRAFT_HANDLE, REPORT_NOTE_MAX } from '@echo-grid-feedback/shared-types';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { createDb } from '../db/client';
import { assertVerifiedPhone } from '../lib/customer-verification';
import { createRepositories } from '../repositories';
import { isBusinessDistributionEnabled, isNetworkFeedEnabled } from './network-flag';
import { CommunityModerationService } from './community-moderation.service';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };

/**
 * COMMUNITY-SCREEN-01F: `POST /network/reports/:handle` lets a signed-in customer report a business post they can see. Same gates as the Feed and engagement
 * (Feed flag, business distribution control, verified phone). The customer id comes from the session, never the body. The answer is always the same generic
 * "received", so a duplicate, a moderator's decision and the author's identity leak nothing; a post the customer could not see is a generic 404.
 */
export const networkReportRoutes = new Hono<Env>();
networkReportRoutes.use('*', customerAuthenticate, rateLimitByCustomer());

const bodySchema = z.object({ reason: z.enum(BUSINESS_POST_REPORT_REASONS), note: z.string().max(REPORT_NOTE_MAX).nullish() }).strict();

networkReportRoutes.post('/:handle', async (c: Context<Env>) => {
  if (!isNetworkFeedEnabled(c.env) || !isBusinessDistributionEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const handle = c.req.param('handle') ?? '';
  if (!NETWORK_DRAFT_HANDLE.test(handle)) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
  const body = await parseJsonBody(c.req.raw, bodySchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    await assertVerifiedPhone(createRepositories(db), c.get('customerId'), 'network');
    c.header('Cache-Control', 'private, no-store');
    return ok(c, await new CommunityModerationService(db).report(c.get('customerId'), handle, body.reason, body.note ?? null), 201);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
