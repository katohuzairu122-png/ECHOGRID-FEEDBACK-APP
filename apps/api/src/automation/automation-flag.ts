/**
 * CONT-07: the automation control. Its OWN switch. Server-side only, disabled by default and FAIL-CLOSED: only the exact string "true" enables the routes;
 * anything else keeps every path a generic 404 (before authentication). Not declared in wrangler.toml. Needs migration 0126 applied. No executor that reaches
 * a customer ships with this block; the runtime is synthetic only.
 */
export const AUTOMATION_CONTROL_KEY = 'AUTOMATION_ENABLED';
export function isAutomationEnabled(env: { AUTOMATION_ENABLED?: string | undefined }): boolean {
  return env.AUTOMATION_ENABLED === 'true';
}
