/** Independent Cloudflare Access application assertion + explicit, expiring read grants.
 * No staff/customer credentials, cookies, database roles or caller-supplied identity headers.
 * Public signing keys are provisioned from the approved Access tenant, never from JWT URLs.
 */
import { permitsEngineeringSubject } from './security-governance';
import {permitsEngineeringActivation} from './ops-readiness';
import type {OpsEvidenceEnv} from './ops-readiness';
import type { SecurityEnv } from './security-governance';

export type EngineeringEnv = SecurityEnv & OpsEvidenceEnv & {
  TECC_ENABLED?: string;
  TECC_ACCESS_POLICY_ATTESTED?: string;
  TECC_ACCESS_ISSUER?: string;
  TECC_ACCESS_AUDIENCE?: string;
  TECC_ACCESS_PUBLIC_JWKS?: string;
  TECC_READ_GRANTS?: string;
};

type RecordValue = Record<string, unknown>;
const object = (v: unknown): v is RecordValue => typeof v === 'object' && v !== null && !Array.isArray(v);
const timestamp = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const base64url = /^[A-Za-z0-9_-]+$/;
function decode(value: string) {
  if (!base64url.test(value)) throw new Error('invalid encoding');
  const bytes = atob(value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '='));
  return Uint8Array.from(bytes, (c) => c.charCodeAt(0));
}
function json(value: string): unknown {
  const bytes = decode(value);
  const decoded = new TextDecoder('utf-8').decode(bytes);
  const encoded = new TextEncoder().encode(decoded);
  if (encoded.length !== bytes.length || encoded.some((byte, i) => byte !== bytes[i])) throw new Error('invalid utf8');
  return JSON.parse(decoded);
}
export const MAX_SESSION_SECONDS = 900;

export async function authorizeEngineering(request: Request, env: EngineeringEnv, now = Math.floor(Date.now() / 1000)): Promise<{ subject: string; permission: 'engineering:read' } | null> {
  try {
    if (env.TECC_ENABLED !== 'true' || env.TECC_ACCESS_POLICY_ATTESTED !== 'true' || !permitsEngineeringActivation(env,now)) return null;
    const issuer = env.TECC_ACCESS_ISSUER;
    const audience = env.TECC_ACCESS_AUDIENCE;
    if (!issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !audience || !/^[a-f0-9]{64}$/.test(audience)) return null;
    const token = request.headers.get('cf-access-jwt-assertion');
    if (!token || token.length > 16384) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [h, p, s] = parts;
    if (!h || !p || !s) return null;
    const header = json(h);
    const claims = json(p);
    if (!object(header) || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid || header.crit !== undefined || !object(claims)) return null;
    if (claims.iss !== issuer || claims.type !== 'app' || !Array.isArray(claims.aud) || claims.aud.length !== 1 || claims.aud[0] !== audience) return null;
    if (typeof claims.sub !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(claims.sub) || typeof claims.email !== 'string' || !claims.email.includes('@') || claims.service_token_status === true) return null;
    if (!permitsEngineeringSubject(env, claims.sub)) return null;
    const { iat, exp, nbf } = claims;
    if (!timestamp(iat) || !timestamp(exp) || !timestamp(nbf) || iat > now || nbf > now || exp <= now || exp <= iat || exp <= nbf || exp - iat > MAX_SESSION_SECONDS) return null;
    const jwks: unknown = JSON.parse(env.TECC_ACCESS_PUBLIC_JWKS ?? 'null');
    if (!object(jwks) || !Array.isArray(jwks.keys) || jwks.keys.length > 8) return null;
    const matching = jwks.keys.filter((key: unknown) => object(key) && key.kid === header.kid);
    if (matching.length !== 1) return null;
    const key: unknown = matching[0];
    if (!object(key) || key.kty !== 'RSA' || key.alg !== 'RS256' || (key.use !== undefined && key.use !== 'sig') || typeof key.n !== 'string' || typeof key.e !== 'string' || key.d !== undefined || decode(key.n).length < 256) return null;
    const publicKey = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: key.n, e: key.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const verified = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, decode(s), new TextEncoder().encode(h + '.' + p));
    if (!verified) return null;
    // Configuration is a private, Owner-managed allowlist. Evaluate on every request.
    const grants: unknown = JSON.parse(env.TECC_READ_GRANTS ?? 'null');
    if (!Array.isArray(grants) || grants.length > 100) return null;
    const found = grants.filter((grant: unknown) => object(grant) && grant.subject === claims.sub);
    if (found.length !== 1) return null;
    const grant: unknown = found[0];
    if (!object(grant) || grant.permission !== 'engineering:read' || !timestamp(grant.expiresAt) || grant.expiresAt <= now || grant.revoked !== false) return null;
    return { subject: claims.sub, permission: 'engineering:read' };
  } catch {
    return null; // Never leak token, claim, key or configuration errors.
  }
}
