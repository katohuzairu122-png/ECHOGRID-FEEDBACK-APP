import { describe, expect, it } from 'vitest';
import { DEPARTMENTS, DEPARTMENT_IDS, departmentOf, isDepartmentId, workspacesFor } from './platform-console';

describe('platform console department registry (PCC-02/03)', () => {
  it('defines exactly the ten Owner departments and never repeats a workspace route', () => {
    expect(DEPARTMENT_IDS).toHaveLength(10);
    const hrefs = DEPARTMENT_IDS.flatMap((d) => DEPARTMENTS[d].map((w) => w.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
  it('mirrors, never widens, the existing role visibility', () => {
    const labels = (role: 'support' | 'billing' | 'admin') => DEPARTMENT_IDS.flatMap((d) => workspacesFor(d, role).map((w) => w.href));
    expect(labels('billing')).not.toContain('/platform/customers');
    expect(labels('billing')).toEqual(['/platform', '/platform/businesses', '/platform/loyalty', '/platform/billing', '/platform/commercial', '/platform/audit-log']);
    expect(labels('billing')).not.toContain('/platform/publishing');
    expect(labels('support')).not.toContain('/platform/commercial');
    expect(labels('support')).not.toContain('/platform/publishing');
    expect(labels('admin')).toEqual(expect.arrayContaining(['/platform/loyalty', '/platform/publishing', '/platform/commercial']));
    expect(labels('support')).not.toContain('/platform/network-moderation');
    expect(labels('support')).toContain('/platform/business-network');
    expect(labels('admin')).toContain('/platform/legal');
    expect(labels('admin')).not.toContain('/platform/support'); // closed by default
    expect(labels('support')).not.toEqual(expect.arrayContaining(['/platform/operations']));
    expect(labels('billing')).not.toEqual(expect.arrayContaining(['/platform/configuration']));
    expect(labels('admin')).toEqual(expect.arrayContaining(['/platform/operations', '/platform/configuration']));
  });
  it('lists a control-gated workspace only when the control is enabled, and only for its role', () => {
    expect(workspacesFor('communications', 'admin', { GOV_ENG_SUPPORT_WEB_ENABLED: true }).map((w) => w.href)).toEqual(['/platform/support', '/platform/communications']);
    expect(workspacesFor('communications', 'admin').map((w) => w.href)).toEqual(['/platform/communications']);
    expect(workspacesFor('communications', 'support', { GOV_ENG_SUPPORT_WEB_ENABLED: true })).toEqual([]);
    for (const id of ['governance', 'communications', 'access'] as const) {
      expect(workspacesFor(id, 'billing').map((w) => w.href)).not.toEqual(expect.arrayContaining(['/platform/enforcement', '/platform/communications', '/platform/access']));
    }
  });
  it('maps a path to its department, deepest match first', () => {
    expect(departmentOf('/platform/customers/abc')).toBe('participants');
    expect(departmentOf('/platform/network-moderation/appeals')).toBe('publishing');
    expect(departmentOf('/platform')).toBe('commandCentre');
    expect(departmentOf('/platform/loyalty')).toBe('network');
    expect(departmentOf('/platform/publishing')).toBe('publishing');
    expect(departmentOf('/platform/commercial')).toBe('commercial');
    expect(departmentOf('/platform/enforcement')).toBe('governance');
    expect(departmentOf('/platform/communications')).toBe('communications');
    expect(departmentOf('/platform/access')).toBe('access');
    expect(departmentOf('/platform/operations')).toBe('systemOperations');
    expect(departmentOf('/platform/configuration')).toBe('configuration');
    expect(departmentOf('/platform/unknown')).toBeNull();
    expect(isDepartmentId('network')).toBe(true);
    expect(isDepartmentId('nope')).toBe(false);
  });
});
