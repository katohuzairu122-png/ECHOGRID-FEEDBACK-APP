import { describe, expect, it } from 'vitest';
import { DEPARTMENT_IDS, workspacesFor, type PlatformRole } from './platform-console';

const hrefs = (role: PlatformRole, on: boolean) => DEPARTMENT_IDS.flatMap((d) => workspacesFor(d, role, { QUALITY_REPORTS_ENABLED: on }).map((w) => w.href));
describe('QUALITY-01 workspace in the console registry', () => {
  it('is listed for support and admin only, and only while the control is on', () => {
    expect(hrefs('support', true)).toContain('/platform/quality');
    expect(hrefs('admin', true)).toContain('/platform/quality');
    expect(hrefs('billing', true)).not.toContain('/platform/quality');
    expect(hrefs('support', false)).not.toContain('/platform/quality');
    expect(hrefs('admin', false)).not.toContain('/platform/quality');
  });
});
