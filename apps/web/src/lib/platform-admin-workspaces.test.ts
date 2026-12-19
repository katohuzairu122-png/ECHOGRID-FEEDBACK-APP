import { describe, expect, it } from 'vitest';
import { ADMIN_CATEGORIES, ADMIN_CATEGORY_IDS, adminCategoriesFor, adminCategoryOf, allRegisteredHrefs } from './platform-admin-workspaces';
import { DEPARTMENT_IDS, workspacesFor } from './platform-console';

const ALL_ON = { GOV_ENG_SUPPORT_WEB_ENABLED: true, QUALITY_REPORTS_ENABLED: true, TRANSLATION_GOVERNANCE_ENABLED: true };

describe('ADMIN-UX-01C workspace categories', () => {
  it('has exactly the eight operational categories', () => {
    expect([...ADMIN_CATEGORY_IDS]).toEqual(['business', 'customers', 'moderation', 'billing', 'network', 'publishing', 'legal', 'operations']);
  });
  it('places every registered workspace in exactly one category and invents none (no feature is lost by consolidating)', () => {
    const mapped = ADMIN_CATEGORY_IDS.flatMap((id) => [...ADMIN_CATEGORIES[id]]);
    expect(new Set(mapped).size).toBe(mapped.length);
    expect([...mapped].sort()).toEqual(allRegisteredHrefs().sort());
  });
  it('lists for each role exactly the workspaces the registry already allows (never widens access)', () => {
    for (const role of ['support', 'billing', 'admin'] as const) {
      const fromRegistry = DEPARTMENT_IDS.flatMap((id) => workspacesFor(id, role, ALL_ON).map((w) => w.href)).filter((h) => h !== '/platform').sort();
      const fromCategories = adminCategoriesFor(role, ALL_ON).flatMap((c) => c.workspaces.map((w) => w.href)).sort();
      expect(fromCategories).toEqual(fromRegistry);
    }
  });
  it('hides a workspace whose deployment control is off and omits empty categories', () => {
    const hrefs = adminCategoriesFor('admin', {}).flatMap((c) => c.workspaces.map((w) => w.href));
    expect(hrefs).not.toContain('/platform/quality');
    expect(hrefs).not.toContain('/platform/support');
    const billing = adminCategoriesFor('billing', {}).map((c) => c.id);
    expect(billing).not.toContain('legal');
    expect(billing).toContain('billing');
  });
  it('maps a pathname to the category that owns it', () => {
    expect(adminCategoryOf('/platform/customers/reports/abc')).toBe('moderation');
    expect(adminCategoryOf('/platform/customers/xyz')).toBe('customers');
    expect(adminCategoryOf('/platform/business-network/partnerships/p1')).toBe('network');
    expect(adminCategoryOf('/platform')).toBeNull();
  });
});
