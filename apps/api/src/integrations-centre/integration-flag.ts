/**
 * CONT-17: the integrations management control. Its OWN switch, server-side only, disabled by default and FAIL-CLOSED: only the exact string "true" enables the routes;
 * anything else keeps every path a generic 404 (before authentication). Not declared in wrangler.toml. Needs migration 0129 applied. No provider is ever called.
 */
export const INTEGRATIONS_CONTROL_KEY = 'INTEGRATIONS_ENABLED';
export function isIntegrationsEnabled(env: { INTEGRATIONS_ENABLED?: string | undefined }): boolean {
  return env.INTEGRATIONS_ENABLED === 'true';
}
