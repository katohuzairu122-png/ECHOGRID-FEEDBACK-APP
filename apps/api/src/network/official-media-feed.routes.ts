import { Hono } from 'hono';
import type { Bindings } from '../config/env';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { createDb } from '../db/client';
import { assertVerifiedPhone } from '../lib/customer-verification';
import { createRepositories } from '../repositories';
import { isNetworkFeedEnabled } from './network-flag';
import { officialMediaEnabled, readOfficialAttachment } from './official-media-attachments';
import { IMAGE_RESPONSE_HEADERS } from '../assets/ingest-image';
import { AppError } from '../lib/errors';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const officialMediaFeedRoutes = new Hono<{ Bindings: Bindings; Variables: CustomerAuthVariables }>();
officialMediaFeedRoutes.use('*', customerAuthenticate, rateLimitByCustomer());
officialMediaFeedRoutes.get('/:id/content', async c => {
  const id = c.req.param('id');
  if (!uuid.test(id) || !isNetworkFeedEnabled(c.env) || !officialMediaEnabled(c.env)) throw new AppError('Not found.',404,'NOT_FOUND');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    await assertVerifiedPhone(createRepositories(db), c.get('customerId'), 'network');
    const media = await readOfficialAttachment(db,c.env,id,'feed');
    return c.body(media.bytes as unknown as ArrayBuffer,200,IMAGE_RESPONSE_HEADERS(media.contentType));
  } finally { c.executionCtx.waitUntil(close()); }
});
