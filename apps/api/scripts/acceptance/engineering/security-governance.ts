/** GOV-ENG-10: private configuration policy. No provider writes or secret-value exposure. */
export type SecurityEnv = {
  TECC_EMERGENCY_LOCKDOWN?: string;
  TECC_REVOKED_SUBJECTS?: string;
  TECC_REVIEW_GRANTS?: string;
  TECC_READ_GRANTS?: string;
  TECC_ACCESS_PUBLIC_JWKS?: string;
  TECC_ACCESS_POLICY_ATTESTED?: string;
};
export type ReviewScope = 'release:review' | 'security:review' | 'recovery:review' | 'audit:review';
const subjectPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const object = (v: unknown): v is Record<string,unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const time = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
function readJson(value: string | undefined, fallback: unknown): unknown {
  if (value === undefined) return fallback;
  if (value.length > 65536) throw Error('invalid configuration');
  return JSON.parse(value);
}
function denyList(env: SecurityEnv): Set<string> | null {
  try {
    const list = readJson(env.TECC_REVOKED_SUBJECTS, []);
    if (!Array.isArray(list) || list.length > 100 || !list.every((s): s is string => typeof s === 'string' && subjectPattern.test(s)) || new Set(list).size !== list.length) return null;
    return new Set(list);
  } catch { return null; }
}
export function permitsEngineeringSubject(env: SecurityEnv, subject: string): boolean {
  if (env.TECC_EMERGENCY_LOCKDOWN !== undefined && env.TECC_EMERGENCY_LOCKDOWN !== 'false') return false;
  const denied = denyList(env);
  return denied !== null && subjectPattern.test(subject) && !denied.has(subject);
}
type Grant = {subject:string; permission: ReviewScope | 'engineering:read'; expiresAt:number; revoked:boolean};
function readGrants(value: string | undefined, review: boolean): Grant[] | null {
  try {
    const list = readJson(value, []);
    if (!Array.isArray(list) || list.length > 100) return null;
    const result: Grant[] = [];
    const seen = new Set<string>();
    for (const row of list) {
      if (!object(row) || typeof row.subject !== 'string' || !subjectPattern.test(row.subject) || !time(row.expiresAt) || typeof row.revoked !== 'boolean') return null;
      const permission = row.permission;
      if (review ? permission !== 'release:review' && permission !== 'security:review' && permission !== 'recovery:review' && permission !== 'audit:review' : permission !== 'engineering:read') return null;
      const k = row.subject + ':' + permission;
      if (seen.has(k)) return null;
      seen.add(k);
      result.push({subject:row.subject,permission:permission as Grant['permission'],expiresAt:row.expiresAt,revoked:row.revoked});
    }
    return result;
  } catch { return null; }
}
/** Call only after the independently signed engineering assertion has been verified. */
export function hasReviewScope(env: SecurityEnv, subject: string, permission: ReviewScope, now = Math.floor(Date.now()/1000)): boolean {
  if (!permitsEngineeringSubject(env, subject)) return false;
  const base = readGrants(env.TECC_READ_GRANTS,false);
  const review = readGrants(env.TECC_REVIEW_GRANTS,true);
  return !!base?.some(g=>g.subject===subject && !g.revoked && g.expiresAt>now) && !!review?.some(g=>g.subject===subject && g.permission===permission && !g.revoked && g.expiresAt>now);
}
function counts(rows: Grant[] | null, denied: Set<string> | null, now: number) {
  if (!rows || !denied) return null;
  return {total:rows.length,active:rows.filter(g=>!g.revoked&&!denied.has(g.subject)&&g.expiresAt>now).length,revoked:rows.filter(g=>g.revoked||denied.has(g.subject)).length,expired:rows.filter(g=>!g.revoked&&!denied.has(g.subject)&&g.expiresAt<=now).length,expiringWithin24h:rows.filter(g=>!g.revoked&&!denied.has(g.subject)&&g.expiresAt>now&&g.expiresAt<=now+86400).length};
}
/** Configuration metadata only, not a claim about provider MFA, rotation or actual privilege enforcement. */
export function securityInventory(env: SecurityEnv, now = Math.floor(Date.now()/1000)) {
  const denied = denyList(env);
  const base = readGrants(env.TECC_READ_GRANTS,false);
  const review = readGrants(env.TECC_REVIEW_GRANTS,true);
  let pinnedKeyCount: number|null = null;
  try {
    const jwks = readJson(env.TECC_ACCESS_PUBLIC_JWKS,null);
    if (object(jwks) && Array.isArray(jwks.keys) && jwks.keys.length>0 && jwks.keys.length<=8) {
      const ids = new Set<string>();
      let valid=true;
      for(const key of jwks.keys) {
        if(!object(key)||typeof key.kid!=='string'||!key.kid||ids.has(key.kid)||key.kty!=='RSA'||key.alg!=='RS256'||typeof key.n!=='string'||typeof key.e!=='string'||key.d!==undefined){valid=false;break;}
        ids.add(key.kid);
      }
      if(valid)pinnedKeyCount=ids.size;
    }
  } catch { /* Invalid key configuration is shown as unknown. */ }
  return {base:counts(base,denied,now),review:counts(review,denied,now),denyCount:denied?.size??null,pinnedKeyCount,policyAttested:env.TECC_ACCESS_POLICY_ATTESTED==='true',lockdown:env.TECC_EMERGENCY_LOCKDOWN===undefined||env.TECC_EMERGENCY_LOCKDOWN==='false'?'off':'deny',providerMfa:'unverified' as const,credentialRotation:'unverified' as const,providerRevocation:'unverified' as const};
}
