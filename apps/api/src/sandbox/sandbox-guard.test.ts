import { describe, expect, it } from 'vitest';
import {
  SANDBOX_FORBIDDEN_CAPABILITIES,
  SandboxIsolationError,
  assertCapability,
  assertRecordAccess,
  checkCapability,
  checkRecordAccess,
} from './sandbox-guard';

describe('sandbox guard', () => {
  it('allows same-environment access', () => {
    expect(checkRecordAccess('sandbox', [{ id: 'a', environment: 'sandbox' }]).allowed).toBe(true);
    expect(checkRecordAccess('live', [{ id: 'a', environment: 'live' }]).allowed).toBe(true);
    expect(checkRecordAccess('live', []).allowed).toBe(true);
  });
  it('refuses cross-environment in both directions and names the records', () => {
    const r = checkRecordAccess('live', [{ id: 's1', environment: 'sandbox' }, { id: 'l1', environment: 'live' }]);
    expect(r).toEqual({ allowed: false, violations: ['cross_environment'], offendingIds: ['s1'] });
    expect(checkRecordAccess('sandbox', [{ id: 'l1', environment: 'live' }]).violations).toEqual(['cross_environment']);
  });
  it('fails closed on untagged, unknown or empty tags', () => {
    expect(checkRecordAccess('live', [{ id: 'x' }]).violations).toEqual(['untagged_record']);
    expect(checkRecordAccess('live', [{ id: 'x', environment: '' }]).violations).toEqual(['untagged_record']);
    expect(checkRecordAccess('live', [{ id: 'x', environment: 'staging' }]).violations).toEqual(['unknown_environment']);
    expect(checkRecordAccess('prod', [{ id: 'x', environment: 'live' }]).violations).toEqual(['unknown_environment']);
  });
  it('orders multiple violations deterministically', () => {
    const r = checkRecordAccess('live', [{ id: 'a', environment: 'sandbox' }, { id: 'b' }]);
    expect(r.violations).toEqual(['untagged_record', 'cross_environment']);
  });
  it('refuses every real-world capability in sandbox and any real_ prefix', () => {
    for (const c of SANDBOX_FORBIDDEN_CAPABILITIES) expect(checkCapability('sandbox', c).violations).toEqual(['forbidden_in_sandbox']);
    expect(checkCapability('sandbox', 'real_something_new').allowed).toBe(false);
    expect(checkCapability('sandbox', 'synthetic_message_preview').allowed).toBe(true);
  });
  it('does not restrict live capabilities and refuses unknown environments', () => {
    expect(checkCapability('live', 'real_message_delivery').allowed).toBe(true);
    expect(checkCapability('qa', 'synthetic').violations).toEqual(['unknown_environment']);
  });
  it('throws a typed error from the assert wrappers', () => {
    expect(() => assertRecordAccess('live', [{ id: 's', environment: 'sandbox' }])).toThrow(SandboxIsolationError);
    expect(() => assertCapability('sandbox', 'real_payment')).toThrow(SandboxIsolationError);
    expect(() => assertCapability('sandbox', 'synthetic')).not.toThrow();
  });
});
