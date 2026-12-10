import { describe, it, expect, vi } from 'vitest';

vi.mock('../middleware/rate-limit', () => ({ rateLimit: () => async (_c: unknown, next: () => Promise<void>) => next() }));
vi.mock('../db/client', () => ({ createDb: vi.fn() }));

import { publicLegalDocumentRoutes } from './legal-documents.routes';
import { createDb } from '../db/client';
import { errorHandler } from '../lib/error-handler';
import { Hono } from 'hono';
import type { Bindings } from '../config/env';

const app = new Hono<{ Bindings: Bindings }>();
app.onError(errorHandler);
app.route('/public/legal', publicLegalDocumentRoutes);
const env = { HYPERDRIVE: {} } as never;
const ctx = { waitUntil: () => undefined, passThroughException: () => undefined } as never;

describe('public legal routes (LEGAL-CENTER-01A)', () => {
  it('answers 404 for an unknown document without opening the database', async () => {
    const res = await app.request('/public/legal/not-a-document', {}, env, ctx);
    expect(res.status).toBe(404);
    expect(createDb).not.toHaveBeenCalled();
  });
  it('rejects a malformed locale or jurisdiction before any database access', async () => {
    expect((await app.request('/public/legal/terms-of-service?locale=xx', {}, env, ctx)).status).toBe(422);
    expect((await app.request('/public/legal/terms-of-service?jurisdiction=nowhere', {}, env, ctx)).status).toBe(422);
    expect(createDb).not.toHaveBeenCalled();
  });
  it('rejects a non-uuid version id', async () => {
    expect((await app.request('/public/legal/terms-of-service/versions/abc', {}, env, ctx)).status).toBe(404);
  });
});
