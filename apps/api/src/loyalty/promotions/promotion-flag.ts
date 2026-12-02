/**
 * CONT-05: the promotions control. Its OWN switch (never NETWORK_FEED_ENABLED or any Tentaship Badges/Shuffle/Drops control). Server-side, disabled
 * by default, FAIL-CLOSED: only the exact string "true" enables the routes; anything else is a generic 404 before authentication. Not in wrangler.toml.
 * The routes are a calculation preview only: no table, no migration, nothing is awarded.
 */
export function isPromotionsEnabled(env: { LOYALTY_PROMOTIONS_ENABLED?: string | undefined }): boolean {
  return env.LOYALTY_PROMOTIONS_ENABLED === 'true';
}
