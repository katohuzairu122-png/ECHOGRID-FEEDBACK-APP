import 'server-only';

/** Opaque browser-only preference namespace; never authorization or completion evidence.
 * Does not expose raw session credentials, email addresses or underlying user IDs. */
export async function guidanceScope(...parts: string[]): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts)));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
