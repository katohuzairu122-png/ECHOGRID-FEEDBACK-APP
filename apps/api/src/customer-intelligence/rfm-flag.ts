/**
 * CONT-04: the customer-intelligence (RFM) control. Its OWN switch. Server-side only, disabled by default and FAIL-CLOSED: only the exact string "true"
 * enables the routes; anything else keeps every path a generic 404 (before authentication). Not declared in wrangler.toml. Needs migration 0125 applied.
 */
export const CUSTOMER_INTELLIGENCE_CONTROL_KEY = 'CUSTOMER_INTELLIGENCE_ENABLED';
export function isCustomerIntelligenceEnabled(env: { CUSTOMER_INTELLIGENCE_ENABLED?: string | undefined }): boolean {
  return env.CUSTOMER_INTELLIGENCE_ENABLED === 'true';
}
