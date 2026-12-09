import { Hono, type Context } from 'hono';
import { sql } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { AppError } from '../lib/errors';
import { createDb, type Database } from '../db/client';
import { assertVerifiedPhone } from '../lib/customer-verification';
import { createRepositories } from '../repositories';
import { R2AssetStore } from '../assets/r2-asset-store';
import { readStoredImage, IMAGE_RESPONSE_HEADERS } from '../assets/ingest-image';
import type { AssetStore } from '../assets/asset-store';
import { isBusinessDistributionEnabled, isNetworkFeedEnabled, isPostImagesEnabled } from './network-flag';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };
const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const notFound = () => new AppError('Not found.', 404, 'NOT_FOUND');

export type PostImageRef = { assetId: string; businessId: string; sha256: string; contentType: string; status: string };

/**
 * CP2-03: the ONE visibility decision for a business post image, evaluated against the database on every request (never cached, nothing signed or
 * shareable). It is the Feed's business-post predicate plus the image conditions: the post is published with an approved live revision and not
 * expired (database clock), its public profile is published and its business active, and the live revision's image is a READY `post_image` that belongs to
 * the SAME business as the post. Anything else (pending, rejected, withdrawn, suspended, expired, profile unpublished, business inactive, image removed or
 * foreign) yields null and the caller answers one generic 404, so nothing reveals why. Draft/submitted revisions are never `live_revision_id`.
 */
export async function findVisiblePostImage(db: Database, handle: string): Promise<PostImageRef | null> {
  const result = await db.execute(sql`
    select a.id as asset_id, a.business_id, a.sha256, a.content_type, a.status
      from network_posts p
      join network_post_revisions r on r.id = p.live_revision_id and r.status = 'approved'
      join business_public_profiles pr on pr.business_id = p.business_id and pr.publication_state = 'published'
      join businesses b on b.id = p.business_id and b.status = 'active' and not b.is_deleted and b.deleted_at is null
      join business_assets a on a.id = r.image_asset_id and a.business_id = p.business_id and a.kind = 'post_image' and a.status = 'ready'
     where p.handle = ${handle} and p.content_class = 'business' and p.state = 'published' and p.expires_at > now()`);
  const row = result.rows[0] as { asset_id: string; business_id: string; sha256: string; content_type: string; status: string } | undefined;
  return row ? { assetId: row.asset_id, businessId: row.business_id, sha256: row.sha256, contentType: row.content_type, status: row.status } : null;
}

export type PostImageRouteOptions = {
  isEnabled: (env: Bindings) => boolean;
  assertVerifiedPhone: (c: Context<Env>, customerId: string) => Promise<void>;
  open: (c: Context<Env>) => Promise<{ db: Database; store: AssetStore; release?: () => void }>;
};

/**
 * GET /network/post-images/:handle/content: customer-facing bytes of an approved business post image. Needs the Feed, business distribution AND the post-images control to be open, a signed-in customer with a verified phone, and a currently visible post. Private, no-store, nosniff, sandboxed.
 */
export function createPostImageRoutes(options: PostImageRouteOptions) {
  const routes = new Hono<Env>();
  routes.use('*', customerAuthenticate, rateLimitByCustomer());
  routes.get('/:handle/content', async (c) => {
    if (!options.isEnabled(c.env)) throw notFound();
    const handle = c.req.param('handle');
    if (!HANDLE.test(handle)) throw notFound();
    await options.assertVerifiedPhone(c, c.get('customerId'));
    const h = await options.open(c);
    try {
      const ref = await findVisiblePostImage(h.db, handle);
      if (!ref) throw notFound();
      const bytes = await readStoredImage(h.store, { businessId: ref.businessId, id: ref.assetId, sha256: ref.sha256, status: ref.status as 'ready' });
      if (!bytes) throw notFound(); // the registry says ready but the object is missing: a graceful 404, the card falls back to text
      return c.body(bytes as unknown as ArrayBuffer, 200, IMAGE_RESPONSE_HEADERS(ref.contentType));
    } finally {
      h.release?.();
    }
  });
  return routes;
}

export const networkPostImageRoutes = createPostImageRoutes({
  isEnabled: (env) => isNetworkFeedEnabled(env) && isBusinessDistributionEnabled(env) && isPostImagesEnabled(env),
  assertVerifiedPhone: async (c, customerId) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try { await assertVerifiedPhone(createRepositories(db), customerId, 'network'); } finally { c.executionCtx.waitUntil(close()); }
  },
  open: async (c) => {
    if (!c.env.ASSET_BUCKET) throw new AppError('Image storage is not configured.', 503, 'STORAGE_NOT_CONFIGURED');
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    return { db, store: new R2AssetStore(c.env.ASSET_BUCKET), release: () => c.executionCtx.waitUntil(close()) };
  },
});
