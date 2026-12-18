import { describe, expect, it } from 'vitest';
import { QUALITY_REPORT_CATEGORIES, QUALITY_REPORT_STATUSES, cleanReportText, normalizeReportRoute, qualityReportInputSchema } from '@echo-grid-feedback/shared-types';
import { isAnonymousReportRoute, isReportPanelExcludedRoute } from './quality-report-routes';

const ctx = { route: '/dashboard', locale: 'en' };
describe('QUALITY-01 shared contract', () => {
  it('has the fourteen categories and the full lifecycle', () => {
    expect(QUALITY_REPORT_CATEGORIES).toHaveLength(14);
    expect(QUALITY_REPORT_CATEGORIES[0]).toBe('SPELLING_ERROR');
    expect(QUALITY_REPORT_CATEGORIES.at(-1)).toBe('OTHER');
    expect(QUALITY_REPORT_STATUSES).toEqual(['SUBMITTED', 'TRIAGED', 'UNDER_REVIEW', 'IN_PROGRESS', 'RESOLVED', 'VERIFIED', 'CLOSED', 'DUPLICATE', 'REJECTED', 'REOPENED']);
  });
  it('normalises routes: no query, hash or identifiers; refuses absolute and protocol-relative URLs', () => {
    expect(normalizeReportRoute('/Dashboard/Branches/3f2b8c1e-1111-4222-8333-444455556666/edit?token=abc#x')).toBe('/dashboard/branches/:id/edit');
    expect(normalizeReportRoute('/b/ABCDEFGHIJKLMNOPQRSTUV')).toBe('/b/:id');
    expect(normalizeReportRoute('https://evil.example/x')).toBeNull();
    expect(normalizeReportRoute('//evil.example/x')).toBeNull();
    expect(normalizeReportRoute('/a b')).toBeNull();
  });
  it('cleans control and bidi-override characters but keeps newlines', () => {
    expect(cleanReportText('a\u0000b‮c\r\n\r\n\r\n\r\nd')).toBe('abc\n\nd');
  });
  it('accepts the minimal context and rejects anything outside the allow-list', () => {
    const ok = qualityReportInputSchema.safeParse({ category: 'OTHER', description: 'Something is wrong', context: ctx });
    expect(ok.success).toBe(true);
    for (const extra of [{ token: 'x' }, { email: 'a@b.c' }, { userId: 'u' }, { cookie: 'c' }, { amount: 5 }]) {
      expect(qualityReportInputSchema.safeParse({ category: 'OTHER', description: 'Something is wrong', context: { ...ctx, ...extra } }).success).toBe(false);
    }
    expect(qualityReportInputSchema.safeParse({ category: 'OTHER', description: 'Something is wrong', context: ctx, role: 'platform_staff' }).success).toBe(false);
  });
  it('limits description length after cleaning', () => {
    expect(qualityReportInputSchema.safeParse({ category: 'OTHER', description: ' ab ', context: ctx }).success).toBe(false);
    expect(qualityReportInputSchema.safeParse({ category: 'OTHER', description: 'x'.repeat(2000), context: ctx }).success).toBe(true);
    expect(qualityReportInputSchema.safeParse({ category: 'OTHER', description: 'x'.repeat(2001), context: ctx }).success).toBe(false);
  });
  it('keeps the panel off sign-in, cashier and kiosk routes', () => {
    for (const p of ['/cashier', '/cashier/x', '/kiosk/y', '/login', '/loyalty/login', '/signup']) expect(isReportPanelExcludedRoute(p)).toBe(true);
    for (const p of ['/dashboard', '/loyalty/dashboard', '/platform']) expect(isReportPanelExcludedRoute(p)).toBe(false);
  });
});

describe('QUALITY-01 batch 6: anonymous report routes', () => {
  it('allows only the public-page allow-list, never sign-in, recovery, cashier, kiosk or signed-in areas', () => {
    for (const p of ['/', '/legal/terms', '/terms', '/privacy', '/refunds', '/support', '/b/some-shop']) expect(isAnonymousReportRoute(p), p).toBe(true);
    for (const p of ['/login', '/signup', '/forgot-password', '/reset-password', '/cashier', '/cashier/account', '/kiosk/x', '/invite/y', '/dashboard', '/platform', '/loyalty/dashboard', '/account', '/verify-email', '/business']) expect(isAnonymousReportRoute(p), p).toBe(false);
  });
});
