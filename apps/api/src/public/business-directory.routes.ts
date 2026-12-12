import { Hono } from 'hono';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { rateLimit } from '../middleware/rate-limit';
import { getPublishedProfile, listPublishedPlaces, listPublishedProfiles } from '../business-profile/public-profile.read';
import { isCardDesignsEnabled } from '../loyalty/card-design/card-design-flag';
import { resolveSupportedLocale } from '@echo-grid-feedback/shared-types';

/**
 * A11 public business directory (extends LANDING-ROLE-01, no second directory). Anonymous and read-only. Public discovery REQUIRES the business's explicit
 * opt-in: only businesses whose BDPN profile was submitted by an owner or manager and approved (publication state `published`) are returned, and only
 * while the business is active and not deleted. Suspended, withdrawn, unpublished and deleted businesses never appear. The list is a card per profile
 * (handle, name, summary, category, logo preset key, city and country, joinable); the detail route adds description, website and published locations.
 * Joining still happens only through the business's own QR code (the existing /loyalty/:token flow); these routes create nothing and never expose
 * customers, staff, finances, private settings, analytics, business ids or slugs. Stacked on the global limiter with the stricter public limiter.
 */
export const publicBusinessDirectoryRoutes = new Hono<{ Bindings: Bindings }>();

publicBusinessDirectoryRoutes.use('*', rateLimit('PUBLIC_RATE_LIMITER'));

const MAX_SEARCH_LENGTH = 80;

publicBusinessDirectoryRoutes.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').slice(0, MAX_SEARCH_LENGTH);
  const rawCategory = (c.req.query('category') ?? '').trim().toLowerCase();
  const category = /^[a-z0-9_]{2,80}$/.test(rawCategory) ? rawCategory : undefined;
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const city = (c.req.query('city') ?? '').slice(0, MAX_SEARCH_LENGTH);
    const country = (c.req.query('country') ?? '').trim().slice(0, 2);
    const list = await listPublishedProfiles(db, { locale: resolveSupportedLocale(c.req.query('locale')), search: q, category, city, country });
    // Categories present in this result (from the authoritative taxonomy), so the landing page never invents a classification.
    const categories = [...new Map(list.flatMap((b) => (b.category ? [[b.category.key, b.category] as const] : []))).values()];
    c.header('Cache-Control', 'public, max-age=60');
    return ok(c, { businesses: list, categories, places: await listPublishedPlaces(db) });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

publicBusinessDirectoryRoutes.get('/:handle', async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const profile = await getPublishedProfile(db, c.req.param('handle'), resolveSupportedLocale(c.req.query('locale')), { cardDesignsEnabled: isCardDesignsEnabled(c.env) });
    if (!profile) throw new AppError('Not found.', 404, 'PROFILE_NOT_FOUND');
    c.header('Cache-Control', 'public, max-age=60');
    return ok(c, profile);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
