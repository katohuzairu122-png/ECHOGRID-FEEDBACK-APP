import { describe, expect, it } from 'vitest';
import { inspectRecovery } from './recovery-governance';
import { AUDIT_INSERT, AUDIT_RECENT, recordAccess, inspectAudit } from './engineering-audit';
import { hasReviewScope } from './security-governance';
const now=Date.parse('2026-12-14T03:00:00Z');
const observation={observedAt:'2026-12-14T02:00:00Z',historyRetentionSeconds:21600,snapshotCount:19,latestSnapshotAt:'2026-12-12T13:26:01Z',defaultBranchProtected:true};
const env={TECC_RECOVERY_REVIEW_ENABLED:'true',TECC_RECOVERY_OBSERVATIONS:JSON.stringify([{...observation,environment:'production'},{...observation,environment:'staging',historyRetentionSeconds:86400}])};
describe('GOV-ENG-11 recovery evidence',()=>{
  it('never treats an observation as a restore proof',()=>{
    const r=inspectRecovery(env,now);expect(r.status).toBe('observed');expect(r.restoreReadiness).toBe('unverified');expect(r.projects[0]?.windowAssessment).toBe('policy-not-configured');
  });
  it('flags a short configured window and stale observations',()=>{
    const r=inspectRecovery({...env,TECC_MIN_RECOVERY_WINDOW_SECONDS:'86400'},now);
    expect(r.projects.map(p=>p.windowAssessment)).toEqual(['below-configured-minimum','meets-configured-minimum']);
    expect(inspectRecovery({...env,TECC_MIN_RECOVERY_WINDOW_SECONDS:'86400'},now+86400000).projects[0]?.windowAssessment).toBe('stale');
  });
  it('rejects missing, duplicate and future observations',()=>{
    expect(inspectRecovery({},now).status).toBe('not-configured');
    expect(inspectRecovery({...env,TECC_RECOVERY_OBSERVATIONS:JSON.stringify([{...observation,environment:'production'},{...observation,environment:'production'}])},now).status).toBe('unavailable');
    expect(inspectRecovery(env,now-86400000).status).toBe('unavailable');
  });
});
describe('GOV-ENG-12 isolated audit evidence',()=>{
  const key='synthetic-test-key-not-a-production-secret';
  const subject='private-engineer';
  it('writes a fixed statement with digest and normalized path only',async()=>{
    let values:unknown[]=[];
    const db={prepare:(sql:string)=>{expect(sql).toBe(AUDIT_INSERT);return {bind:(...args:unknown[])=>{values=args;return {run:async()=>({success:true})};}};}} as unknown as D1Database;
    expect(await recordAccess({TECC_AUDIT_ENABLED:'true',TECC_AUDIT_DB:db,TECC_AUDIT_HMAC_KEY:key},subject,'/private/secret?token=x','unknown-route',now)).toBe('recorded');
    expect(values[1]).toBe(now);expect(values[2]).toMatch(/^[a-f0-9]{64}$/);expect(values[3]).toBe('other');expect(JSON.stringify(values)).not.toContain(subject);expect(JSON.stringify(values)).not.toContain(key);
  });
  it('fails closed on missing or failing enabled storage',async()=>{
    expect(await recordAccess({},subject,'/audit','allowed',now)).toBe('disabled');
    expect(await recordAccess({TECC_AUDIT_ENABLED:'true'},subject,'/audit','allowed',now)).toBe('unavailable');
    const db={prepare:()=>{throw Error('private-error');}} as unknown as D1Database;
    expect(await recordAccess({TECC_AUDIT_ENABLED:'true',TECC_AUDIT_DB:db,TECC_AUDIT_HMAC_KEY:key},subject,'/audit','allowed',now)).toBe('unavailable');
  });
  it('reads fixed aggregate counts, never row identities',async()=>{
    const db={prepare:(sql:string)=>{expect(sql).toBe(AUDIT_RECENT);return {bind:(value:number)=>{expect(value).toBe(now-86400000);return {all:async()=>({success:true,results:[{decision:'allowed',total:3}]})};}};}} as unknown as D1Database;
    expect(await inspectAudit({TECC_AUDIT_ENABLED:'true',TECC_AUDIT_DB:db},now)).toEqual({status:'observed',counts:{allowed:3,'scope-denied':0,'method-denied':0,'unknown-route':0}});
  });
  it('does not inherit recovery or audit review from engineering access',()=>{
    const base={TECC_READ_GRANTS:JSON.stringify([{subject,permission:'engineering:read',expiresAt:9999999999,revoked:false}])};
    expect(hasReviewScope(base,subject,'audit:review')).toBe(false);
    expect(hasReviewScope(base,subject,'recovery:review')).toBe(false);
  });
});
