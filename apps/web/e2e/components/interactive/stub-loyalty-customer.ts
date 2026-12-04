/**
 * Browser-test stand-in for the customer server actions (the real module is server-only). Behaviour is chosen by the page's ?state= query so one bundle
 * serves every QR state. Synthetic tokens only; nothing here talks to any API.
 */
const state = new URLSearchParams(location.search).get('state') ?? 'ok';
const inHours = (h: number) => new Date(Date.now() + h * 3600 * 1000).toISOString();
let renewals = 0;
export interface CustomerQrCredential { token: string; expiresAt: string }
export type CardQrResult = ({ status: 'ok' } & CustomerQrCredential) | { status: 'unavailable' | 'unauthorized' };
export async function loadCardQrAction(): Promise<CardQrResult> {
  await new Promise((r) => setTimeout(r, 150));
  if (state === 'unavailable') return { status: 'unavailable' };
  if (state === 'unauthorized') return { status: 'unauthorized' };
  if (state === 'expired') return { status: 'ok', token: 'synthetic-expired-token', expiresAt: inHours(-1) };
  return { status: 'ok', token: 'synthetic-identity-token-0001', expiresAt: inHours(24) };
}
export async function refreshCustomerQrAction(): Promise<CustomerQrCredential> {
  renewals += 1;
  (window as unknown as { __renewals: number }).__renewals = renewals;
  return { token: `synthetic-renewed-token-${renewals}`, expiresAt: inHours(24) };
}
export async function revokeCustomerQrAction(): Promise<CustomerQrCredential> {
  return { token: 'synthetic-replaced-token', expiresAt: inHours(24) };
}
