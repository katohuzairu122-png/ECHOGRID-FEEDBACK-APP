/**
 * CONT-18: the loyalty analytics control. Its OWN switch, server-side only, disabled by default and FAIL-CLOSED: only the exact string "true" enables the route;
 * anything else keeps it a generic 404 (before authentication). Not declared in wrangler.toml. Read-only; needs no migration.
 */
export const LOYALTY_ANALYTICS_CONTROL_KEY = 'LOYALTY_ANALYTICS_ENABLED';
export function isLoyaltyAnalyticsEnabled(env: { LOYALTY_ANALYTICS_ENABLED?: string | undefined }): boolean {
  return env.LOYALTY_ANALYTICS_ENABLED === 'true';
}
