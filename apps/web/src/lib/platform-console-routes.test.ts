import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEPARTMENTS, DEPARTMENT_IDS } from './platform-console';

/** PCC-15/16: the registry is the console's navigation source, so a workspace that points at a page that does not exist is a broken release. */
describe('platform console registry integrity (PCC-15/16)', () => {
  it('every workspace href is backed by a real page and every department except none is populated for admin', () => {
    const app = resolve(__dirname, '../app');
    for (const id of DEPARTMENT_IDS) {
      expect(DEPARTMENTS[id].length, `${id} has a workspace`).toBeGreaterThan(0);
      for (const w of DEPARTMENTS[id]) {
        const page = w.href === '/platform' ? resolve(app, 'platform/page.tsx') : resolve(app, w.href.replace(/^\//, ''), 'page.tsx');
        expect(existsSync(page), `${w.href} -> ${page}`).toBe(true);
      }
    }
  });
  it('lists every department for the admin role', () => {
    for (const id of DEPARTMENT_IDS) expect(DEPARTMENTS[id].some((w) => w.roles.includes('admin')), id).toBe(true);
  });
});
