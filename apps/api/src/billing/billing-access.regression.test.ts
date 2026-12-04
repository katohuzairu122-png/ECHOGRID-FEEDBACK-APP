import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * COM-ACQ-05 / COM-ACQ-06: billing information stays private and is enforced by the API, not by navigation.
 * Structural guard over the real router source: any new billing route must carry an explicit billing permission,
 * and the router must keep authentication, tenant resolution and the business-wide-access gate (which cashiers fail).
 */
describe('billing route access (COM-ACQ-05)', () => {
  const source = readFileSync(join(__dirname, 'billing.routes.ts'), 'utf8');

  it('authenticates, resolves the tenant and requires business-wide access for every billing route', () => {
    expect(source).toMatch(/billingRoutes\.use\('\*',\s*authenticate,\s*resolveTenantContext,\s*requireBusinessWideAccess\)/);
  });

  it('every billing route declares billing:view (read) or billing:manage (write)', () => {
    const routes = [...source.matchAll(/billingRoutes\.(get|post|put|patch|delete)\('([^']+)'(?:,\s*([^\n]*))?/g)];
    expect(routes.length).toBeGreaterThanOrEqual(5);
    for (const [, method = '', path = '', rest] of routes) {
      const expected = method === 'get' ? "requirePermission('billing:view')" : "requirePermission('billing:manage')";
      expect(rest ?? '', `${method.toUpperCase()} ${path}`).toContain(expected);
    }
  });

  it('exposes no unauthenticated billing read route and does not mount billing on the public router', () => {
    const publicRoutes = readFileSync(join(__dirname, '../public/business-directory.routes.ts'), 'utf8');
    expect(publicRoutes).not.toMatch(/billing|subscription|plan/i);
  });
});
