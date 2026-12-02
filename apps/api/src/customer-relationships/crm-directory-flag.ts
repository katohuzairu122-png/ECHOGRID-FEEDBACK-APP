/**
 * CCP-03: the CRM customer-directory control. Its OWN switch, independent of every other control. Server-side only, disabled by default and FAIL-CLOSED:
 * only the exact string "true" enables the routes; anything else keeps every path a generic 404 (before authentication). Not declared in wrangler.toml.
 * The directory is a read model over existing tables (no migration). Enabling it is an Owner decision: it lists a business's own members to its
 * management roles and is separate from the cashier phone/name lookup (D-C2), which this does not touch.
 */
export const CRM_DIRECTORY_CONTROL_KEY = 'CRM_DIRECTORY_ENABLED';
export function isCrmDirectoryEnabled(env: { CRM_DIRECTORY_ENABLED?: string | undefined }): boolean {
  return env.CRM_DIRECTORY_ENABLED === 'true';
}
