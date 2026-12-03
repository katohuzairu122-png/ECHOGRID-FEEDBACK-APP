/**
 * CONT-12: the communications control. Its OWN switch, server-side only, disabled by default and FAIL-CLOSED: only the exact string "true" enables the routes;
 * anything else keeps every path a generic 404 (before authentication). Not declared in wrangler.toml. Needs migration 0127 applied. Delivery is synthetic only:
 * no real message is ever sent by this block, whatever the flag says.
 */
export const COMMUNICATIONS_CONTROL_KEY = 'COMMUNICATIONS_ENABLED';
export function isCommunicationsEnabled(env: { COMMUNICATIONS_ENABLED?: string | undefined }): boolean {
  return env.COMMUNICATIONS_ENABLED === 'true';
}
