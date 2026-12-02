import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';
import { isCrmDirectoryEnabled } from './crm-directory-flag';
import { crmDirectoryRoutes } from './crm-directory.routes';

const app = new Hono();
app.onError((err, c) => (err instanceof AppError ? c.json({ success: false, error: { code: err.code } }, err.status as 404) : c.json({ success: false }, 500)));
app.route('/crm', crmDirectoryRoutes);
const call = (path: string, env: Record<string, unknown>) => app.request(path, { headers: { Authorization: 'Bearer x' } }, env);

describe('CRM directory flag (CONT-03)', () => {
  it('is enabled only by the exact string "true"', () => {
    expect(isCrmDirectoryEnabled({})).toBe(false);
    for (const v of ['', 'TRUE', 'True', '1', 'yes', ' true', 'true ']) expect(isCrmDirectoryEnabled({ CRM_DIRECTORY_ENABLED: v }), JSON.stringify(v)).toBe(false);
    expect(isCrmDirectoryEnabled({ CRM_DIRECTORY_ENABLED: 'true' })).toBe(true);
  });
  it('answers a generic 404 for every path, before authentication, when the control is off', async () => {
    for (const env of [{}, { CRM_DIRECTORY_ENABLED: 'false' }, { CRM_DIRECTORY_ENABLED: 'TRUE' }]) {
      for (const path of ['/crm/customers', '/crm/customers/00000000-0000-4000-8000-000000000000', '/crm/customers?search=a']) {
        const res = await call(path, env);
        expect(res.status, path).toBe(404);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe('NOT_FOUND');
      }
    }
  });
  it('registers only read routes', () => {
    const routes = (crmDirectoryRoutes as unknown as { routes: { method: string; path: string }[] }).routes.filter((r) => r.path !== '/*');
    expect(new Set(routes.map((r) => r.method))).toEqual(new Set(['GET']));
    for (const r of routes) expect(r.path).toMatch(/^\/customers/);
  });
});
