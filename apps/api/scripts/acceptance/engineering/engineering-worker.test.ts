import { beforeAll, describe, expect, it } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import { authorizeEngineering } from './engineering-auth';
import type { EngineeringEnv } from './engineering-auth';
import { handleEngineering } from './engineering-worker';
import {proofKinds} from './ops-readiness';
import {AUDIT_RECENT} from './engineering-audit';

const now = Math.floor(Date.now() / 1000);
const issuer = 'https://synthetic.cloudflareaccess.com';
const audience = 'a'.repeat(64);
const subject = 'synthetic-engineer';
const keyId = 'synthetic-key';
let keys: { publicKey: import('node:crypto').KeyObject; privateKey: import('node:crypto').KeyObject };
let env: EngineeringEnv & {TECC_AUDIT_DB:D1Database;TECC_AUDIT_HMAC_KEY:string};
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
beforeAll(() => {
  keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = keys.publicKey.export({ format: 'jwk' });
  env = {
    TECC_ENABLED: 'true', TECC_ACCESS_POLICY_ATTESTED: 'true',
    TECC_OPS_ACTIVATION_REQUIRED:'true',TECC_OPS_ENVIRONMENT:'staging',TECC_OPS_RELEASE_SHA:'a'.repeat(40),TECC_AUDIT_ENABLED:'true',
    TECC_OPS_READINESS_EVIDENCE:JSON.stringify({environment:'staging',commit:'a'.repeat(40),expiresAt:now+3600,custody:{primary:'synthetic-primary',recovery:'synthetic-recovery',recoveryTested:true},proofs:proofKinds.map(kind=>({kind,status:'verified',reference:'synthetic-'+kind,commit:'a'.repeat(40)}))}),
    TECC_AUDIT_HMAC_KEY:'synthetic-only-hmac-key-at-least-32-bytes',
    TECC_AUDIT_DB:{prepare:(sql:string)=>({bind:()=>({run:async()=>({success:true}),all:async()=>({success:sql===AUDIT_RECENT,results:[]})})})} as unknown as D1Database,
    TECC_ACCESS_ISSUER: issuer, TECC_ACCESS_AUDIENCE: audience,
    TECC_ACCESS_PUBLIC_JWKS: JSON.stringify({ keys: [{ ...jwk, kid: keyId, alg: 'RS256', use: 'sig' }] }),
    TECC_READ_GRANTS: JSON.stringify([{ subject, permission: 'engineering:read', expiresAt: now + 3600, revoked: false }]),
  };
});
function token(overrides: Record<string, unknown> = {}, header: Record<string, unknown> = {}) {
  const data = encode({ alg: 'RS256', kid: keyId, ...header }) + '.' + encode({ iss: issuer, aud: [audience], type: 'app', sub: subject, email: 'engineer@example.invalid', iat: now - 5, nbf: now - 5, exp: now + 600, ...overrides });
  return data + '.' + sign('RSA-SHA256', Buffer.from(data), keys.privateKey).toString('base64url');
}
function request(assertion?: string, path = '/', method = 'GET') {
  return new Request('https://engineering.example.invalid' + path, { method, headers: assertion ? { 'cf-access-jwt-assertion': assertion } : { authorization: 'Bearer ordinary-platform-token', cookie: 'session=ordinary', 'cf-access-authenticated-user-email': 'engineer@example.invalid' } });
}
describe('GOV-ENG-03/04 engineering boundary', () => {
  it('denies disabled or unattested configuration and ordinary platform sessions', async () => {
    expect(await authorizeEngineering(request(token()), { ...env, TECC_ENABLED: 'false' }, now)).toBeNull();
    expect(await authorizeEngineering(request(token()), { ...env, TECC_ACCESS_POLICY_ATTESTED: 'false' }, now)).toBeNull();
    expect(await authorizeEngineering(request(), env, now)).toBeNull();
    expect(await authorizeEngineering(request(token()), {}, now)).toBeNull();
  });
  it('refuses missing mandatory activation evidence even with a valid signature',async()=>{
    const {TECC_OPS_ACTIVATION_REQUIRED: omitted,...missing}=env;void omitted;
    expect(await authorizeEngineering(request(token()),missing,now)).toBeNull();
  });
  it('accepts only a signed assertion for the granted subject', async () => {
    expect(await authorizeEngineering(request(token()), env, now)).toEqual({ subject, permission: 'engineering:read' });
    expect(await authorizeEngineering(request(token({ sub: 'other' })), env, now)).toBeNull();
  });
  it('denies wrong issuer, audience, global and service tokens and invalid times', async () => {
    for (const claim of [{ iss: 'https://other.cloudflareaccess.com' }, { aud: ['other'] }, { type: 'org' }, { sub: '' }, { service_token_status: true }, { exp: now }, { iat: now + 1 }, { nbf: now + 1 }, { exp: now + 3600 }]) {
      expect(await authorizeEngineering(request(token(claim)), env, now)).toBeNull();
    }
  });
  it('denies tampering, unknown keys and algorithm substitutions', async () => {
    const [h, p, s] = token().split('.');
    expect(await authorizeEngineering(request(h + '.' + encode({ sub: subject }) + '.' + s), env, now)).toBeNull();
    expect(await authorizeEngineering(request(h + '.' + p + '.' + 'A'.repeat(342)), env, now)).toBeNull();
    expect(await authorizeEngineering(request(token({}, { kid: 'unknown' })), env, now)).toBeNull();
    expect(await authorizeEngineering(request(token({}, { alg: 'none' })), env, now)).toBeNull();
  });
  it('denies revoked, expired, malformed and duplicate grants on subsequent requests', async () => {
    const active = { subject, permission: 'engineering:read', expiresAt: now + 600, revoked: false };
    for (const grants of [[{ ...active, revoked: true }], [{ ...active, expiresAt: now }], [{ ...active, permission: 'admin' }], [active, active], []]) {
      expect(await authorizeEngineering(request(token()), { ...env, TECC_READ_GRANTS: JSON.stringify(grants) }, now)).toBeNull();
    }
    expect(await authorizeEngineering(request(token()), { ...env, TECC_READ_GRANTS: '{' }, now)).toBeNull();
  });
  it('enforces emergency lockdown and subject revocation on signed sessions', async () => {
    expect(await authorizeEngineering(request(token()), {...env,TECC_EMERGENCY_LOCKDOWN:'true'}, now)).toBeNull();
    expect(await authorizeEngineering(request(token()), {...env,TECC_EMERGENCY_LOCKDOWN:'TRUE'}, now)).toBeNull();
    expect(await authorizeEngineering(request(token()), {...env,TECC_REVOKED_SUBJECTS:JSON.stringify([subject])}, now)).toBeNull();
    expect(await authorizeEngineering(request(token()), {...env,TECC_REVOKED_SUBJECTS:'invalid'}, now)).toBeNull();
  });
  it('does not expose review data through ordinary engineering grants', async () => {
    const audit=()=>{};
    for(const path of ['/releases','/security']){
      const response=await handleEngineering(request(token(),path),env,audit);
      expect(await response.text()).toContain('Additional');
    }
  });
  it('fails closed when required audit storage is unavailable',async()=>{
    const result=await handleEngineering(request(token(),'/database'),{...env,TECC_AUDIT_DB:{prepare:()=>{throw Error('synthetic unavailable');}} as unknown as D1Database},()=>{});
    expect(result.status).toBe(503);
  });
  it('exercises scoped recovery and audit review, then revocation, without provider access',async()=>{
    const scoped={...env,TECC_REVIEW_GRANTS:JSON.stringify(['recovery:review','audit:review'].map(permission=>({subject,permission,expiresAt:now+600,revoked:false})))};
    const audit=()=>{};
    const recovery=await handleEngineering(request(token(),'/recovery'),scoped,audit);
    expect(recovery.status).toBe(200);expect(await recovery.text()).toContain('Restoration readiness: unverified');
    const auditPage=await handleEngineering(request(token(),'/audit'),scoped,audit);
    expect(auditPage.status).toBe(200);expect(await auditPage.text()).toContain('last 24 hours');
    expect(await (await handleEngineering(request(token(),'/releases'),scoped,audit)).text()).toContain('Additional release review permission required');
    expect((await handleEngineering(request(token(),'/audit'),{...scoped,TECC_REVOKED_SUBJECTS:JSON.stringify([subject])},audit)).status).toBe(404);
  });
  it('protects every page, returns no cached private content and exposes no write routes', async () => {
    const audit = () => {};
    for (const path of ['/', '/architecture', '/development', '/infrastructure', '/database', '/diagnostics', '/incidents', '/releases', '/security', '/integrations', '/recovery', '/audit']) {
      const denied = await handleEngineering(request(undefined, path), env, audit);
      expect(denied.status).toBe(404);
      expect(await denied.text()).toBe('Not found');
      const ok = await handleEngineering(request(token(), path), env, audit);
      expect(ok.status).toBe(200);
      expect(ok.headers.get('Cache-Control')).toContain('no-store');
      expect(ok.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
      expect(await ok.text()).toContain('TENTASHIP / ENGINEERING');
    }
    expect((await handleEngineering(request(token(), '/database', 'POST'), env, audit)).status).toBe(405);
    expect((await handleEngineering(request(token(), '/api/secret'), env, audit)).status).toBe(404);
  });
  it('audits only fixed outcomes and authorized subject, not assertions or credentials', async () => {
    const events: unknown[] = [];
    await handleEngineering(request(), env, (event) => events.push(event));
    await handleEngineering(request(token()), env, (event) => events.push(event));
    expect(events).toEqual([{ event: 'tecc.access', result: 'denied' }, { event: 'tecc.access', result: 'allowed', subject }]);
  });
});
