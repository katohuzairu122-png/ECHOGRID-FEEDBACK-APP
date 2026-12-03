import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../lib/errors';
import { isCardDesignsEnabled } from './card-design-flag';
import { cardDesignRoutes } from './card-design.routes';

const app = new Hono();
app.onError((error, c) => c.json({ code: error instanceof AppError ? error.code : 'ERROR' }, error instanceof AppError ? error.status : 500));
app.route('/', cardDesignRoutes);

describe('card-design control', () => {
  it.each([undefined, '', 'false', 'TRUE', '1', ' true', 'true '])('is disabled for %j', (value) => {
    expect(isCardDesignsEnabled({ CARD_DESIGNS_ENABLED: value })).toBe(false);
  });
  it('is enabled only for the exact string "true"', () => {
    expect(isCardDesignsEnabled({ CARD_DESIGNS_ENABLED: 'true' })).toBe(true);
  });
  it('answers a generic 404 before authentication when disabled, on every path', async () => {
    for (const [method, path] of [['GET', '/programmes/1'], ['POST', '/programmes/1'], ['GET', '/x'], ['PUT', '/x'], ['POST', '/x/publish'], ['POST', '/x/archive']] as const) {
      const res = await app.request(path, { method }, { CARD_DESIGNS_ENABLED: 'false' } as never);
      expect(res.status, `${method} ${path}`).toBe(404);
    }
  });
});
