import {describe,it,expect} from 'vitest';
import {inspectProvisioning,resourceIds,opsProvisioningProofKinds} from './ops-provisioning-preflight';
import type {OpsProvisioningRecord} from './ops-provisioning-preflight';
const commit='a'.repeat(40),expected={environment:'staging' as const,commit};
const complete:OpsProvisioningRecord={environment:'staging',commit,expiresAt:2000,decisions:Array.from({length:14},(_,i)=>({id:'GE-D'+String(i+1).padStart(2,'0'),status:'approved',reference:'synthetic-decision-'+i,conditionsSatisfied:true})),resources:resourceIds.map(id=>({id,identity:'staging-'+id,verificationRef:'synthetic-resource-'+id,status:'verified',environment:'staging'})),proofs:opsProvisioningProofKinds.map(kind=>({kind,status:'verified',reference:'synthetic-'+kind,commit,environment:'staging'})),stagingAcceptanceRef:null,provisioningApprovalRef:'synthetic-provision',migrationApprovalRef:'synthetic-migration',deploymentApprovalRef:'synthetic-deploy',activationApprovalRef:'synthetic-activation'};
describe('GOV-OPS-FINAL-07 isolated provisioning evidence gates',()=>{
 it('accepts complete staging attestations for review only and never authorizes execution',()=>{expect(inspectProvisioning(complete,expected,null,1000)).toMatchObject({status:'attested-review-ready',executionAuthorized:false});});
 it('rejects stale and wrong release, duplicate resource identities and reused approvals',()=>{for(const bad of [{...complete,expiresAt:1000},{...complete,commit:'b'.repeat(40)},{...complete,resources:[...complete.resources,complete.resources[0]]},{...complete,migrationApprovalRef:complete.provisioningApprovalRef}])expect(inspectProvisioning(bad,expected,null,1000).status).toBe('blocked');});
 it('keeps later gates blocked when ratification or a required resource is absent',()=>{
 const r=inspectProvisioning({...complete,decisions:complete.decisions.slice(1),resources:complete.resources.slice(1)},expected,null,1000);
 expect(r.stages[0]?.blockers).toContain('decision:GE-D01');expect(r.stages[1]?.blockers).toContain('resource:'+resourceIds[0]);expect(r.stages[3]?.blockers).toContain('preceding-stage-blocked');
 });
 it('requires separate staging predecessor and rejects resource reuse across environments',()=>{
 const prod={...complete,environment:'production',resources:complete.resources.map(v=>({...v,environment:'production'})),proofs:complete.proofs.map(v=>({...v,environment:'production'})),stagingAcceptanceRef:'synthetic-staging-acceptance'};
 const prodExpected={environment:'production' as const,commit};
 expect(inspectProvisioning(prod,prodExpected,complete,1000).status).toBe('blocked');
 const isolated={...prod,resources:prod.resources.map(v=>({...v,identity:'production-'+v.id}))};
 expect(inspectProvisioning(isolated,prodExpected,null,1000).status).toBe('blocked');
 expect(inspectProvisioning(isolated,prodExpected,complete,1000).status).toBe('attested-review-ready');
 });
});
