import { describe, expect, it } from 'vitest';
import { SCREENING_CHECK_IDS, type ScreeningResult } from '@echo-grid-feedback/shared-types';
import { parseScreeningResult, viewScreening } from './community-screening-view';

const result = (over: Partial<ScreeningResult> = {}): ScreeningResult => ({
  policyVersion: 'builtin-provisional-1',
  verdict: 'eligible',
  progress: { passed: 9, total: 9 },
  checks: SCREENING_CHECK_IDS.map((id) => ({ id, status: 'passed' as const, applicable: id !== 'terms_acknowledgement' })),
  ...over,
});

describe('parseScreeningResult', () => {
  it('accepts the documented shape', () => expect(parseScreeningResult(result())).toEqual(result()));
  it.each([
    ['null', null], ['a string', 'ok'], ['no checks', { ...result(), checks: undefined }],
    ['an unknown verdict', { ...result(), verdict: 'published' }],
    ['a missing check', { ...result(), checks: result().checks.slice(1) }],
    ['a duplicated check', { ...result(), checks: [...result().checks.slice(1), result().checks[1]] }],
    ['an unknown status', { ...result(), checks: result().checks.map((c, i) => (i === 0 ? { ...c, status: 'approved' } : c)) }],
    ['an unknown reason', { ...result(), checks: result().checks.map((c, i) => (i === 0 ? { ...c, reasonCode: 'made_up' } : c)) }],
    ['bad progress', { ...result(), progress: { passed: 5, total: 2 } }],
    ['no progress', { ...result(), progress: undefined }],
  ])('rejects %s (never a pass)', (_name, value) => expect(parseScreeningResult(value)).toBeNull());
});

describe('viewScreening', () => {
  it('hides checks the policy does not apply and counts only the rest', () => {
    const view = viewScreening(result());
    expect(view.checks.map((c) => c.id)).not.toContain('terms_acknowledgement');
    expect(view.total).toBe(9);
    expect(view.passed).toBe(9);
    expect(view.percent).toBe(100);
  });
  it('counts corrections and keeps the server verdict untouched', () => {
    const checks = result().checks.map((c) => (c.id === 'contact_info' ? { ...c, status: 'needs_correction' as const, reasonCode: 'email_or_phone' as const } : c));
    const view = viewScreening(result({ checks, verdict: 'correction_required' }));
    expect(view.verdict).toBe('correction_required');
    expect(view.corrections).toBe(1);
    expect(view.passed).toBe(8);
    expect(view.percent).toBe(89);
    expect(view.checks.find((c) => c.id === 'contact_info')?.reasonCode).toBe('email_or_phone');
  });
  it('does not turn pending checks into passes', () => {
    const checks = result().checks.map((c) => ({ ...c, status: 'checking' as const }));
    const view = viewScreening(result({ checks, verdict: 'checking' }));
    expect(view.passed).toBe(0);
    expect(view.percent).toBe(0);
  });
});
