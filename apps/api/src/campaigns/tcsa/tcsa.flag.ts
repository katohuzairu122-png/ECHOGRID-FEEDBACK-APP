/** TCSA: the commercial campaign control. Its OWN switch, server-side only, disabled by default and FAIL-CLOSED: only the exact string "true" opens the routes; anything else is a generic 404 before authentication. Needs migration 0199. Even when open, no capability works until the Owner approves a commercial grant (`entitlements/tcsa-grants.ts`). */
export const TCSA_CONTROL_KEY = 'TCSA_COMMERCIAL_ENABLED';
export function isTcsaEnabled(env: { TCSA_COMMERCIAL_ENABLED?: string | undefined }): boolean {
  return env.TCSA_COMMERCIAL_ENABLED === 'true';
}
