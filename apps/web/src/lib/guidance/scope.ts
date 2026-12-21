import 'server-only';

/** Opaque browser-only preference namespace; never authorization or completion evidence.
 * Does not expose raw session credentials, email addresses or underlying user IDs. */
export async function guidanceScope(...parts: string[]): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts)));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The customer's stable subject (customers.id) read from the access token's payload, for namespacing local preferences only. The token was
 * already verified by the API on this request; the value is never used for authorization, and only its hash leaves the server. A rotating
 * session changes the token, not the subject, so a paused guide stays paused after a refresh.
 */
export function customerSubject(token: string | undefined): string | undefined {
  const payload = token?.split('.')[1];
  if (!payload) return undefined;
  try {
    const decoded = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) as { sub?: unknown };
    return typeof decoded.sub === 'string' && decoded.sub.length > 0 && decoded.sub.length <= 128 ? decoded.sub : undefined;
  } catch {
    return undefined;
  }
}
