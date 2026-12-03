/** CONT-16: the kiosk control. Its OWN switch, server-side only, disabled by default and FAIL-CLOSED: only the exact string "true" enables the routes; anything else keeps every path a generic 404 (before authentication). Not declared in wrangler.toml. Needs migration 0128 and a KIOSK_CREDENTIAL_PEPPER secret (without it every kiosk request is refused). */
export const KIOSK_CONTROL_KEY = 'KIOSK_ENABLED';
export function isKioskEnabled(env: { KIOSK_ENABLED?: string | undefined }): boolean {
  return env.KIOSK_ENABLED === 'true';
}
