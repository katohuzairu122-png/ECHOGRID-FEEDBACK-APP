/**
 * CONT-16: kiosk terminal credentials. A credential is `kt_<terminal id without dashes>.<256-bit secret, base64url>`. Only HMAC-SHA256(pepper, secret) is stored. The
 * terminal id in the credential is a lookup key and is not secret; knowing it without the secret authenticates nothing. Comparison is constant-time over the hex hashes.
 */
const SECRET_BYTES = 32;
const CRED = /^kt_([0-9a-f]{32})\.([A-Za-z0-9_-]{43})$/;

const b64url = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const undash = (id: string): string => id.replace(/-/g, '');
const redash = (h: string): string => `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;

export function newCredential(terminalId: string): { credential: string; secret: string } {
  const secret = b64url(crypto.getRandomValues(new Uint8Array(SECRET_BYTES)));
  return { credential: `kt_${undash(terminalId)}.${secret}`, secret };
}

export function parseCredential(headerValue: string | undefined | null): { terminalId: string; secret: string } | null {
  if (!headerValue || !headerValue.startsWith('Kiosk ')) return null;
  const m = CRED.exec(headerValue.slice('Kiosk '.length));
  return m ? { terminalId: redash(m[1]!), secret: m[2]! } : null;
}

export async function hashSecret(secret: string, pepper: string): Promise<string> {
  if (!pepper || pepper.length < 32) throw new Error('kiosk pepper not configured');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(secret)));
}

/** Constant-time equality of two equal-length hex strings (unequal lengths are simply unequal). */
export function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Opaque, stable, business-scoped reference a kiosk may display. It is not reversible to a customer and differs per business. */
export async function displayRef(businessId: string, customerId: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`kiosk-ref:${businessId}:${customerId}`))).slice(0, 16);
}
