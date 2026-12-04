import { describe, expect, it } from 'vitest';
import { ACCOUNT_CHOOSER_PATH, BUSINESS_HOME, CUSTOMER_HOME, chooserDestinations, postSignInRoute } from './post-sign-in-route';

const only = { customer: { customer: true, business: false }, business: { customer: false, business: true }, both: { customer: true, business: true }, none: { customer: false, business: false } };

describe('postSignInRoute (CX-28)', () => {
  it('customer only opens Community, business only opens the dashboard, nobody opens nothing', () => {
    expect(postSignInRoute(only.customer, undefined)).toBe(CUSTOMER_HOME);
    expect(postSignInRoute(only.business, undefined)).toBe(BUSINESS_HOME);
    expect(postSignInRoute(only.none, '/dashboard')).toBeNull();
  });
  it('a verified dual identity is offered both workspaces, never auto-routed', () => {
    expect(postSignInRoute(only.both, undefined)).toBe(ACCOUNT_CHOOSER_PATH);
    expect(postSignInRoute(only.both, '/dashboard/loyalty')).toBe(`${ACCOUNT_CHOOSER_PATH}?next=${encodeURIComponent('/dashboard/loyalty')}`);
  });
  it('a dual identity that already chose an entry on the sign-in chooser is not asked to choose again', () => {
    expect(postSignInRoute(only.both, undefined, 'business')).toBe(BUSINESS_HOME);
    expect(postSignInRoute(only.both, '/dashboard/team', 'business')).toBe('/dashboard/team');
    expect(postSignInRoute(only.both, '/loyalty/dashboard/qr', 'business')).toBe(BUSINESS_HOME); // a customer path never carries into the business area
    expect(postSignInRoute(only.both, undefined, 'customer')).toBe(CUSTOMER_HOME);
  });
  it('a chosen entry never grants a workspace whose credential did not verify', () => {
    expect(postSignInRoute(only.customer, undefined, 'business')).toBe(CUSTOMER_HOME);
    expect(postSignInRoute(only.business, undefined, 'customer')).toBe(BUSINESS_HOME);
    expect(postSignInRoute(only.none, undefined, 'business')).toBeNull();
  });
  it('keeps a contextual business-QR enrolment destination for a customer, and ignores it for a business user', () => {
    const qr = '/loyalty/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJxciJ9.c2lnbmF0dXJl';
    expect(postSignInRoute(only.customer, qr)).toBe(qr);
    expect(postSignInRoute(only.business, qr)).toBe(BUSINESS_HOME);
  });
  it('never sends a customer into the business area or a business user into the customer area', () => {
    expect(postSignInRoute(only.customer, '/dashboard/team')).toBe(CUSTOMER_HOME);
    expect(postSignInRoute(only.business, '/loyalty/dashboard/qr')).toBe(BUSINESS_HOME);
    expect(postSignInRoute(only.business, '/platform/admin')).toBe(BUSINESS_HOME);
  });
  it('honours same-role deep links (team invitations, customer pages) and normalises the legacy customer home', () => {
    expect(postSignInRoute(only.business, '/dashboard/team/invitations?x=1')).toBe('/dashboard/team/invitations?x=1');
    expect(postSignInRoute(only.customer, '/loyalty/dashboard/qr')).toBe('/loyalty/dashboard/qr');
    expect(postSignInRoute(only.customer, '/loyalty/dashboard')).toBe(CUSTOMER_HOME);
  });
  it.each(['https://evil.example/', '//evil.example/dashboard', '/\\evil.example', '/%5Cevil.example', 'javascript:alert(1)', '/dashboard\r\nSet-Cookie: x=1', 42, null, {}, 'x'.repeat(5000)])(
    'rejects the malicious or malformed return destination %j for every outcome',
    (bad) => {
      expect(postSignInRoute(only.customer, bad)).toBe(CUSTOMER_HOME);
      expect(postSignInRoute(only.business, bad)).toBe(BUSINESS_HOME);
      expect(postSignInRoute(only.both, bad)).toBe(ACCOUNT_CHOOSER_PATH);
    },
  );
  it('chooser buttons apply the same rules to the carried return path', () => {
    expect(chooserDestinations('/dashboard/team')).toEqual({ customer: CUSTOMER_HOME, business: '/dashboard/team' });
    expect(chooserDestinations('/loyalty/dashboard/qr')).toEqual({ customer: '/loyalty/dashboard/qr', business: BUSINESS_HOME });
    expect(chooserDestinations('//evil.example')).toEqual({ customer: CUSTOMER_HOME, business: BUSINESS_HOME });
  });
});
