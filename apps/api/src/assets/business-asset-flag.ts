/** CONT-20: business asset upload/retrieval control. Its OWN switch, server-side only, disabled by default and FAIL-CLOSED: only the exact string "true" enables the routes. Even when enabled, no upload is accepted unless an ASSET_BUCKET binding exists; no bucket is provisioned or bound by this change. */
export const BUSINESS_ASSETS_CONTROL_KEY = 'BUSINESS_ASSETS_ENABLED';
export function isBusinessAssetsEnabled(env: { BUSINESS_ASSETS_ENABLED?: string | undefined }): boolean {
  return env.BUSINESS_ASSETS_ENABLED === 'true';
}
