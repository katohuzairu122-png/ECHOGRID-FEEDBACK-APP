import { describe, expect, it } from 'vitest';
import { evaluateProtection, inspectRelease } from './release-governance';
import { hasReviewScope, permitsEngineeringSubject, securityInventory } from './security-governance';
import type { SecurityEnv } from './security-governance';
const main='a'.repeat(40), old='b'.repeat(40);
const token='synthetic-read-token';
const now=100000;
const subject='engineer';
const config:SecurityEnv={TECC_READ_GRANTS:JSON.stringify([{subject,permission:'engineering:read',expiresAt:now+100,revoked:false}]),TECC_REVIEW_GRANTS:JSON.stringify([{subject,permission:'security:review',expiresAt:now+100,revoked:false}])};
const run=(commit:string,event:string,conclusion:string|null='success',status='completed')=>({id:10,head_sha:commit,head_branch:'main',event,status,conclusion,actor:{login:'never expose'},html_url:'https://invalid.example'});
const response=(body:unknown)=>new Response(JSON.stringify(body));
describe('GOV-ENG-09 release observation',()=>{
  it('does not call the provider until explicitly enabled',async()=>{
    expect((await inspectRelease({},async()=>{throw Error('unexpected network');})).status).toBe('not-configured');
  });
  it('uses only fixed GET endpoints and compares main CI and release commit',async()=>{
    const calls:string[]=[];
    const report=await inspectRelease({TECC_RELEASE_REVIEW_ENABLED:'true',TECC_GITHUB_READ_TOKEN:token},async(url,init)=>{
      calls.push(url);expect(init.method).toBe('GET');expect(init.redirect).toBe('error');expect(url.startsWith('https://api.github.com/repos/katohuzairu122-png/ECHOGRID-FEEDBACK-APP/')).toBe(true);
      if(url.endsWith('/branches/main'))return response({name:'main',commit:{sha:main}});
      if(url.includes('ci-cd.yml'))return response({workflow_runs:[run(main,'push')]});
      if(url.includes('deploy-production.yml'))return response({workflow_runs:[run(old,'workflow_dispatch')]});
      if(url.includes('migrate-production.yml'))return response({workflow_runs:[]});
      return response({name:'production',protection_rules:[{type:'required_reviewers',prevent_self_review:true,reviewers:[{reviewer:{login:'private'}}]}],deployment_branch_policy:{custom_branch_policies:true}});
    });
    expect(calls).toHaveLength(5);expect(report.ci.run?.commit).toBe(main);expect(report.deployment.run?.commit).toBe(old);expect(report.migration.status).toBe('not-observed');expect(report.protection.preventSelfReview).toBe(true);
    expect(JSON.stringify(report)).not.toContain('private');expect(JSON.stringify(report)).not.toContain(token);
  });
  it('does not substitute older success or wrong SHA for latest evidence',async()=>{
    const report=await inspectRelease({TECC_RELEASE_REVIEW_ENABLED:'true',TECC_GITHUB_READ_TOKEN:token},async(url)=>{
      if(url.endsWith('/branches/main'))return response({name:'main',commit:{sha:main}});
      if(url.includes('ci-cd.yml'))return response({workflow_runs:[run(main,'push','failure'),run(main,'push')]});
      if(url.includes('deploy-production.yml'))return response({workflow_runs:[run(main,'push')]});
      return new Response('',{status:403});
    });
    expect(report.ci.run?.conclusion).toBe('failure');expect(report.deployment.status).toBe('unavailable');expect(report.protection.status).toBe('unavailable');
    expect(evaluateProtection({name:'staging',protection_rules:[]}).status).toBe('unavailable');
  });
});
describe('GOV-ENG-10 security review and emergency revocation',()=>{
  it('requires independent, active, exact review scope and base grant',()=>{
    expect(hasReviewScope(config,subject,'security:review',now)).toBe(true);
    expect(hasReviewScope(config,subject,'release:review',now)).toBe(false);
    expect(hasReviewScope({...config,TECC_READ_GRANTS:'[]'},subject,'security:review',now)).toBe(false);
    expect(hasReviewScope(config,subject,'security:review',now+101)).toBe(false);
  });
  it('denies revocation, malformed configurations and duplicate review grants',()=>{
    expect(permitsEngineeringSubject({...config,TECC_REVOKED_SUBJECTS:JSON.stringify([subject])},subject)).toBe(false);
    expect(permitsEngineeringSubject({...config,TECC_REVOKED_SUBJECTS:'bad'},subject)).toBe(false);
    expect(hasReviewScope({...config,TECC_EMERGENCY_LOCKDOWN:'true'},subject,'security:review',now)).toBe(false);
    const duplicate=JSON.parse(config.TECC_REVIEW_GRANTS!);
    expect(hasReviewScope({...config,TECC_REVIEW_GRANTS:JSON.stringify([...duplicate,...duplicate])},subject,'security:review',now)).toBe(false);
  });
  it('reports only aggregate configuration evidence and unknown provider controls',()=>{
    const report=securityInventory(config,now);
    expect(report.base?.active).toBe(1);expect(report.review?.expiringWithin24h).toBe(1);
    expect(report.providerMfa).toBe('unverified');expect(report.credentialRotation).toBe('unverified');
    expect(JSON.stringify(report)).not.toContain(subject);
    expect(securityInventory({...config,TECC_READ_GRANTS:'bad'},now).base).toBeNull();
  });
});
