/** Navigation visibility only (same server-side switch name as the API; exact "true"). It grants nothing: both screens and every API route stay fail-closed on their own. */
export function isTcsaWebEnabled(): boolean {
  return process.env.TCSA_COMMERCIAL_ENABLED === 'true';
}
