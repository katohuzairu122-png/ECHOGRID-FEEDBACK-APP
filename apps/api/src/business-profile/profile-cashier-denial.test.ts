import { describe, expect, it } from 'vitest';
import { isCashierRouteAllowed } from '../middleware/cashier-scope';

/** A11: a cashier-scoped token is restricted by an explicit allowlist. None of the profile, publication or card-design paths is on it. */
describe('cashier tokens cannot manage the public profile or card designs', () => {
  const paths = [
    '/business-profile', '/business-profile/draft', '/business-profile/submit', '/business-profile/withdraw', '/business-profile/republish',
    '/platform/business-profiles', '/platform/messaging-policy',
    '/loyalty-card-designs/starters', '/loyalty-card-designs/programmes/00000000-0000-4000-8000-000000000000/from-starter', '/loyalty-card-designs/preview',
  ];
  it.each(paths)('refuses %s for every method', (path) => {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) expect(isCashierRouteAllowed(method, path), `${method} ${path}`).toBe(false);
  });
});
