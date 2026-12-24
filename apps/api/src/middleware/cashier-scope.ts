import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { Bindings } from '../config/env';
import { verifyCashierAccessToken } from '../auth/jwt';
import { AppError } from '../lib/errors';
import type { AuthVariables } from './authenticate';

/**
 * CASHIER-PWA-01 C2: the deny-by-default route allow-list for cashier-scoped tokens.
 *
 * A cashier token (see auth/jwt.ts) is a normal staff identity narrowed to ONE business (and optionally ONE branch)
 * and to the counter routes below. Everything else, including every route added in the future, is refused until it
 * is listed here on purpose. Existing authorization (authenticate, resolveTenantContext, requirePermission) still
 * applies to every listed route; this list only narrows, it never grants.
 *
 * Paths are relative to /api/v1 and are matched exactly (method and path, no wildcard segments beyond a single
 * path parameter, no trailing slash). CASHIER-FINAL-RECONCILIATION: the former onboarding-invite issuer (CASHIER-AUTH-02D) was
 * withdrawn from this list: Invite Customers is not a cashier function, so a cashier token is now refused on it with
 * CASHIER_ROUTE_DENIED (any relocation to the owner-facing Cashier App needs separate Owner approval). Administrative areas (billing, team, roles, settings, loyalty programme and
 * reward configuration, analytics, platform, internal) are deliberately absent.
 */
export type CashierRoute = { method: 'GET' | 'POST'; pattern: RegExp; label: string };

const PARAM = '[^/?#]+';

export const CASHIER_ALLOWED_ROUTES: readonly CashierRoute[] = [
  {
    method: 'POST',
    pattern: /^\/loyalty\/actions\/resolve-customer$/,
    label: 'POST /loyalty/actions/resolve-customer',
  },
  {
    // NGMP-06: the branch-scoped list of customers who just identified at a kiosk, and opening one of them in the SAME serving workflow. Both need
    // `loyalty:serve`, are flag-gated (404 while KIOSK_ENABLED is off), never write a balance, and are limited to the session's branch.
    method: 'GET',
    pattern: /^\/loyalty\/kiosk-checkins$/,
    label: 'GET /loyalty/kiosk-checkins',
  },
  {
    method: 'POST',
    pattern: /^\/loyalty\/actions\/resolve-kiosk-checkin$/,
    label: 'POST /loyalty/actions/resolve-kiosk-checkin',
  },
  {
    // TCSA: the identified customer's active campaign tickets, and redeeming one against the purchase just recorded. `loyalty:serve`, flag-gated (404 while
    // TCSA_COMMERCIAL_ENABLED is off), customer from the signed lookup token, branch from the session; no points or ledger movement.
    method: 'POST',
    pattern: /^\/loyalty\/actions\/customer-tickets$/,
    label: 'POST /loyalty/actions/customer-tickets',
  },
  {
    method: 'POST',
    pattern: /^\/loyalty\/actions\/redeem-ticket$/,
    label: 'POST /loyalty/actions/redeem-ticket',
  },
  // TCSA-06-R01: native product promotions at the counter (flag-gated, `loyalty:serve`, lookup-token bound): offers for the identified customer and a merchant-attested sale. Reversal is NOT here (business-wide staff only).
  {
    method: 'POST',
    pattern: /^\/loyalty\/actions\/customer-product-offers$/,
    label: 'POST /loyalty/actions/customer-product-offers',
  },
  {
    method: 'POST',
    pattern: /^\/loyalty\/actions\/confirm-product-sale$/,
    label: 'POST /loyalty/actions/confirm-product-sale',
  },
  {
    method: 'POST',
    pattern: /^\/loyalty\/actions\/lookup-customer$/,
    label: 'POST /loyalty/actions/lookup-customer',
  },
  {
    // HFR-11-R02 (Owner directive 2): progressive recognition and opening one candidate. `loyalty:serve`; business members only, masked, handle-bound to this
    // staff user and business; throttled and audited per query. Reads and re-signs a lookup token only; no ledger or membership write.
    method: 'POST',
    pattern: /^\/loyalty\/actions\/lookup-candidates$/,
    label: 'POST /loyalty/actions/lookup-candidates',
  },
  {
    method: 'POST',
    pattern: /^\/loyalty\/actions\/resolve-candidate$/,
    label: 'POST /loyalty/actions/resolve-candidate',
  },
  {
    // CASHIER-CX-02C (Owner directive): a read-only preview of what a purchase would earn, so the cashier confirms against the real programme rules.
    // It writes nothing, consumes no cap, and runs the same eligibility, branch and session checks as the purchase.
    method: 'POST',
    pattern: /^\/loyalty\/actions\/purchase-preview$/,
    label: 'POST /loyalty/actions/purchase-preview',
  },
  {
    method: 'POST',
    pattern: /^\/loyalty\/actions\/lookup-purchase$/,
    label: 'POST /loyalty/actions/lookup-purchase',
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/loyalty/accounts/${PARAM}/purchase$`),
    label: 'POST /loyalty/accounts/:id/purchase',
  },
  {
    // LPC-05 / LPC-06: hands over one earned programme reward for the scanned account (the customer card lists them).
    method: 'POST',
    pattern: new RegExp(`^/loyalty/accounts/${PARAM}/entitlements/${PARAM}/redeem$`),
    label: 'POST /loyalty/accounts/:id/entitlements/:entitlementId/redeem',
  },
  {
    method: 'GET',
    pattern: new RegExp(`^/loyalty/redemptions/${PARAM}$`),
    label: 'GET /loyalty/redemptions/:code',
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/loyalty/redemptions/${PARAM}/confirm$`),
    label: 'POST /loyalty/redemptions/:code/confirm',
  },
  {
    // QUALITY-01 batch 5 (Owner-approved allow-list addition): a cashier may SUBMIT a product-problem report, nothing else. History and reopen stay off the
    // cashier surface. The route keeps its own authentication, the feature gate (404 while QUALITY_REPORTS_ENABLED is off) and rate limit, tags the
    // reporter as 'cashier' from the token, and a cashier panel exists only on the Account screen, never on a transaction screen.
    method: 'POST',
    pattern: /^\/staff-quality-reports$/,
    label: 'POST /staff-quality-reports',
  },
  { method: 'GET', pattern: /^\/businesses\/me$/, label: 'GET /businesses/me' },
  { method: 'GET', pattern: /^\/auth\/me$/, label: 'GET /auth/me' },
];

const API_PREFIX = '/api/v1';

/** Returns the path relative to /api/v1, or null if the path is not under it. */
export function toApiPath(pathname: string): string | null {
  return pathname.startsWith(`${API_PREFIX}/`) ? pathname.slice(API_PREFIX.length) : null;
}

export function isCashierRouteAllowed(method: string, apiPath: string): boolean {
  return CASHIER_ALLOWED_ROUTES.some(
    (route) => route.method === method && route.pattern.test(apiPath),
  );
}

/**
 * Reads the scope claims of a bearer token WITHOUT verifying the signature. That is safe for this one purpose: the
 * result is only ever used to apply a STRICTER rule. A token that claims a cashier scope is restricted; stripping the
 * claim would break the signature, and every route still verifies the token for real (authenticate and the other
 * verifiers). Returns undefined when the header carries no scope claim at all.
 */
export function peekScopeClaims(
  authorization: string | undefined,
): { client: unknown } | undefined {
  if (!authorization?.startsWith('Bearer ')) return undefined;
  const parts = authorization.slice('Bearer '.length).split('.');
  if (parts.length !== 3 || !parts[1]) return undefined;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = new TextDecoder().decode(
      Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), (ch) =>
        ch.charCodeAt(0),
      ),
    );
    const payload: unknown = JSON.parse(json);
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return undefined;
    const record = payload as Record<string, unknown>;
    if ('client' in record || 'bid' in record || 'brid' in record) return { client: record.client };
  } catch {
    // Not a decodable token: it cannot carry a scope; the route's own verification refuses it.
  }
  return undefined;
}

/**
 * Global guard, mounted on the whole /api/v1 router before any route. It sits in front of EVERY bearer-token
 * surface (staff routes, platform routes, internal routes and routes that verify tokens themselves), so a cashier
 * token is refused before any handler runs, whichever route it is aimed at. (Since SEC-CASHIER-R1 the audit recorder sits in
 * front of it, so a refusal also writes a security event: one insert, no lookup.)
 */
/**
 * Sets the audit identity (user and cashier binding) from a FULLY verified cashier token, for the audit recorder to use
 * when the request is refused. Does nothing for a token that does not verify.
 */
async function attributeVerifiedCashier(c: Context<{ Bindings: Bindings; Variables: Partial<AuthVariables> }>): Promise<void> {
  const header = c.req.header('authorization');
  if (!header?.startsWith('Bearer ')) return;
  try {
    const verified = await verifyCashierAccessToken(header.slice('Bearer '.length), c.env.JWT_ACCESS_SECRET);
    c.set('userId', verified.sub);
    c.set('cashier', { businessId: verified.bid, branchId: verified.brid ?? null });
  } catch {
    // Not a valid cashier token: leave the event unattributed.
  }
}

export const cashierScopeGuard = createMiddleware<{
  Bindings: Bindings;
  Variables: Partial<AuthVariables>;
}>(async (c, next) => {
  const claims = peekScopeClaims(c.req.header('authorization'));
  if (claims !== undefined) {
    const apiPath = toApiPath(c.req.path);
    if (
      claims.client !== 'cashier' ||
      apiPath === null ||
      !isCashierRouteAllowed(c.req.method, apiPath)
    ) {
      // SEC-CASHIER-R1 (F2): attribute the denial to the cashier ONLY when the token verifies (signature, expiry and
      // every claim). The unverified peek above is used solely to refuse; it is never used as an identity. A forged,
      // expired or malformed token is therefore recorded as an unattributed security event, not blamed on anyone.
      await attributeVerifiedCashier(c);
      throw new AppError(
        'This token cannot be used for this request.',
        403,
        'CASHIER_ROUTE_DENIED',
      );
    }
  }
  await next();
});
