import { describe, expect, it } from 'vitest';
import { DEPARTMENT_IDS, workspacesFor, type PlatformRole } from './platform-console';

const hrefs = (role: PlatformRole, on: boolean) => DEPARTMENT_IDS.flatMap((d) => workspacesFor(d, role, { TRANSLATION_GOVERNANCE_ENABLED: on }).map((w) => w.href));
describe('I18N-GOV-02F workspace in the console registry', () => {
  it('is listed for support and admin only, and only while its own control is on', () => {
    expect(hrefs('support', true)).toContain('/platform/translation');
    expect(hrefs('admin', true)).toContain('/platform/translation');
    expect(hrefs('billing', true)).not.toContain('/platform/translation');
    expect(hrefs('support', false)).not.toContain('/platform/translation');
    expect(hrefs('admin', false)).not.toContain('/platform/translation');
  });
});
