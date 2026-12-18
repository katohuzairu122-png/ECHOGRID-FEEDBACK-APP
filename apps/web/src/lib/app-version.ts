// No imports on purpose: next.config.ts loads this file before the workspace TypeScript packages can be resolved. The pattern mirrors
// QUALITY_APP_VERSION_PATTERN (packages/shared-types); app-version.test.ts fails if the two ever differ.
const APP_VERSION_PATTERN = /^[A-Za-z0-9._+-]{1,32}$/;

/**
 * MASTER-INFRA (CL-01): the application version stamped on every quality report is derived automatically from the build, so it is no longer an
 * operator-set variable. An explicit APP_VERSION wins (local override), otherwise the first 12 characters of the commit being built (GITHUB_SHA in CI,
 * which is the exact commit the governed deploy workflows pin). Anything that does not match the report pattern yields '' and the field is omitted.
 */
export function deriveAppVersion(env: Record<string, string | undefined>): string {
  const explicit = env.APP_VERSION?.trim();
  const candidate = explicit && explicit.length > 0 ? explicit : (env.GITHUB_SHA ?? '').trim().slice(0, 12);
  return APP_VERSION_PATTERN.test(candidate) ? candidate : '';
}
