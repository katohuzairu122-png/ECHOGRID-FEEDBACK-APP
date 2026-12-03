/**
 * CCP-04: the card-design control. Its OWN switch, independent of every Tentaship and Community control. Server-side only, disabled by default and
 * FAIL-CLOSED: only the exact string "true" enables the routes; anything else keeps every path a generic 404 (before authentication). Not declared in
 * wrangler.toml. The routes read the `loyalty_card_designs` table (migration 0123), which must be applied before this is switched on.
 */
export const CARD_DESIGNS_CONTROL_KEY = 'CARD_DESIGNS_ENABLED';
export function isCardDesignsEnabled(env: { CARD_DESIGNS_ENABLED?: string | undefined }): boolean {
  return env.CARD_DESIGNS_ENABLED === 'true';
}
