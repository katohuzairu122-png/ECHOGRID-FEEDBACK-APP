import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CASHIER-PWA-01 Group 2 conformance: everything the cashier app calls must be inside C2's locked nine-route
 * allow-list (apps/api/src/middleware/cashier-scope.ts: the nine counter routes; the former onboarding-invite route was withdrawn by CASHIER-FINAL-RECONCILIATION). The list is restated here on purpose: if a Group 2 change ever
 * needs another endpoint, this test fails and the allow-list conflict must be reported, not silently widened.
 */
const ALLOWED = new Set([
  'POST /loyalty/actions/resolve-customer',
  'POST /loyalty/actions/lookup-customer',
  // HFR-11-R02: progressive recognition among this business's members, and opening one candidate (`loyalty:serve`, handle-bound, throttled, audited).
  'POST /loyalty/actions/lookup-candidates',
  'POST /loyalty/actions/resolve-candidate',
  'POST /loyalty/actions/lookup-purchase',
  'POST /loyalty/actions/purchase-preview',
  'POST /loyalty/accounts/:p/purchase',
  'POST /loyalty/accounts/:p/entitlements/:p/redeem',
  'GET /loyalty/redemptions/:p',
  'POST /loyalty/redemptions/:p/confirm',
  'GET /businesses/me',
  // NGMP-06: read-only kiosk check-in list and opening one in the existing workflow (both `loyalty:serve`, flag-gated, branch-scoped by the signed session).
  'GET /loyalty/kiosk-checkins',
  'POST /loyalty/actions/resolve-kiosk-checkin',
  // TCSA-OPS-03: the identified customer's active campaign tickets and applying one to the purchase just recorded (`loyalty:serve`, flag-gated, lookup-token bound, branch from the session).
  'POST /loyalty/actions/customer-tickets',
  'POST /loyalty/actions/redeem-ticket',
  // TCSA-06-R01: native product promotions at the counter (offers for the identified customer; a merchant-attested sale).
  'POST /loyalty/actions/customer-product-offers',
  'POST /loyalty/actions/confirm-product-sale',
  'GET /auth/me',
  'POST /staff-quality-reports',
]);

const read = (rel: string) => readFileSync(resolve(__dirname, '..', '..', rel), 'utf8');
const normalise = (p: string) => p.replace(/\$\{[^}]+\}/g, ':p');

/** Every apiFetch / cashierApiFetch call: its path template and, within the call, the method. */
function calls(source: string, fn: string): { method: string; path: string }[] {
  const out: { method: string; path: string }[] = [];
  const re = new RegExp(`${fn}(?:<[^>]*>)?\\(\\s*([\`'])([^\`']+)\\1([\\s\\S]*?)\\)\\s*;?\\n`, 'g');
  for (const m of source.matchAll(re)) {
    const method = /method:\s*'(\w+)'/.exec(m[3] ?? '')?.[1] ?? 'GET';
    out.push({ method, path: normalise(m[2]!) });
  }
  return out;
}

describe('cashier app stays inside the nine-route allow-list', () => {
  it('the reused Serve Customers actions only call allowed routes', () => {
    const unified = calls(read('lib/actions/unified-qr.ts'), 'apiFetch');
    expect(unified.length).toBeGreaterThanOrEqual(6);
    for (const c of unified) expect(ALLOWED, `${c.method} ${c.path}`).toContain(`${c.method} ${c.path}`);
  });

  it('the redemption lookup and confirm actions only call allowed routes', () => {
    const src = read('lib/actions/loyalty.ts');
    const tail = src.slice(src.indexOf('export async function lookupRedemptionAction'));
    const found = calls(tail, 'apiFetch');
    expect(found).toHaveLength(2);
    for (const c of found) expect(ALLOWED, `${c.method} ${c.path}`).toContain(`${c.method} ${c.path}`);
  });

  it('the cashier layout reads only /auth/me through its own client; no cashier code calls anything else', () => {
    const own = [
      ...calls(read('components/cashier/cashier-shell.tsx'), 'cashierApiFetch'),
      ...calls(read('app/cashier/page.tsx'), 'cashierApiFetch'),
    ];
    expect(own).toEqual([{ method: 'GET', path: '/auth/me' }]);
    // The cashier actions make no direct API call at all; everything reuses the Serve Customers actions.
    expect(calls(read('lib/cashier/actions.ts'), 'apiFetch')).toEqual([]);
    expect(calls(read('lib/cashier/auth-api.ts'), 'apiFetch')).toEqual([]);
  });

  it('the cashier report action calls only the one approved report route', () => {
    const found = calls(read('lib/cashier/quality-report-action.ts'), 'apiFetch');
    expect(found).toEqual([{ method: 'POST', path: '/staff-quality-reports' }]);
    for (const c of found) expect(ALLOWED, `${c.method} ${c.path}`).toContain(`${c.method} ${c.path}`);
  });

  it('the cashier sign-in endpoints are the C3 auth routes, which take no bearer token', () => {
    const src = read('lib/cashier/actions.ts');
    expect(src).toContain('postCashierAuth');
    expect(read('lib/cashier/auth-api.ts')).toContain('/auth/cashier/');
    expect(src).not.toMatch(/\/platform|\/team|\/billing|\/businesses\//);
  });
});

describe('CASHIER-FINAL-RECONCILIATION: the cashier interface exposes only Serve, Redeem and essential utilities', () => {
  it('the cashier route tree contains only approved pages and narrowly scoped utilities', () => {
    const root = resolve(__dirname, '..', '..', 'app', 'cashier');
    const pages: string[] = [];
    const utilities: string[] = [];
    const walk = (dir: string, rel: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) walk(resolve(dir, e.name), `${rel}/${e.name}`);
        else if (/^page\.tsx?$/.test(e.name)) pages.push(rel || '/');
        else if (/^route\.tsx?$/.test(e.name)) utilities.push(rel || '/');
      }
    };
    walk(root, '');
    expect(pages.sort()).toEqual(['/', '/account', '/login', '/redeem']);
    expect(utilities.sort()).toEqual(['/api/kiosk-checkins', '/card-media/[slot]', '/manifest.webmanifest', '/session/refresh']);
    const feed = read('app/cashier/api/kiosk-checkins/route.ts');
    expect(feed).toMatch(/export async function GET\(/);
    expect(feed).not.toMatch(/export async function (POST|PUT|PATCH|DELETE)\(/);
    expect(feed).toContain('runInCashierSurface');
    expect(feed).not.toMatch(/searchParams/); // scope comes from the signed session, never the request
    const media = read('app/cashier/card-media/[slot]/route.ts');
    expect(media).toMatch(/export async function POST\(/);
    expect(media).not.toMatch(/export async function (GET|PUT|PATCH|DELETE)\(/);
    expect(media).toContain('/loyalty/actions/resolve-customer?cardMediaSlot=');
    expect(existsSync(resolve(root, 'invite'))).toBe(false);
  });
});
