/** GOV-OPS-FINAL-07. Offline evidence evaluator only. Never creates or changes
 * provider resources, never reads secrets, never grants authorization. */
import {z} from 'zod';
import manifest from './provisioning-manifest.json';
const decisionIds=Array.from({length:14},(_,i)=>'GE-D'+String(i+1).padStart(2,'0'));
export const resourceIds=manifest.resources.map(r=>r.id);
const ref=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/);
const sha=z.string().regex(/^[a-f0-9]{40}$/);
const environment=z.enum(['staging','production']);
const decision=z.strictObject({id:z.string(),status:z.enum(['approved','conditional','pending','rejected','deferred']),reference:ref.nullable(),conditionsSatisfied:z.boolean()});
const resource=z.strictObject({id:z.string(),identity:ref,verificationRef:ref,status:z.enum(['verified','pending','failed']),environment});
const proofKinds=['account-custody','independent-recovery','protected-release-environment','migration-prefix','restore-rehearsal','rollback-plan','current-main-ci','api-web-provenance','private-access-mfa','engineering-audit','governance-role','authenticated-browser','feature-approval'] as const;
const proof=z.strictObject({kind:z.enum(proofKinds),status:z.enum(['verified','pending','failed']),reference:ref,commit:sha,environment});
const record=z.strictObject({environment,commit:sha,expiresAt:z.number().int().positive(),decisions:z.array(decision).max(14),resources:z.array(resource).max(100),proofs:z.array(proof).max(proofKinds.length),stagingAcceptanceRef:ref.nullable(),provisioningApprovalRef:ref.nullable(),migrationApprovalRef:ref.nullable(),deploymentApprovalRef:ref.nullable(),activationApprovalRef:ref.nullable()});
export const opsProvisioningProofKinds=proofKinds;
export type OpsProvisioningRecord=z.infer<typeof record>;
const stages=['provisioning-review','migration-review','deployment-review','activation-review'] as const;
type Stage=typeof stages[number];
const stageProofs:Record<Stage,readonly (typeof proofKinds[number])[]>={
 'provisioning-review':['account-custody','independent-recovery','protected-release-environment'],
 'migration-review':['migration-prefix','restore-rehearsal','rollback-plan','current-main-ci'],
 'deployment-review':['api-web-provenance'],
 'activation-review':['private-access-mfa','engineering-audit','governance-role','authenticated-browser','feature-approval'],
};
export function inspectProvisioning(input:unknown,expected:{environment:'staging'|'production';commit:string},otherEnvironment:unknown,now=Math.floor(Date.now()/1000)){
 const empty=(reason:string)=>({status:'blocked' as const,stages:stages.map(stage=>({stage,blockers:[reason]})),executionAuthorized:false as const});
 const parsed=record.safeParse(input);
 if(!parsed.success)return empty('invalid-evidence-record');
 const r=parsed.data;
 if(r.environment!==expected.environment||r.commit!==expected.commit||r.expiresAt<=now)return empty('stale-or-wrong-release');
 const duplicates=(items:string[])=>new Set(items).size!==items.length;
 if(duplicates(r.decisions.map(d=>d.id))||duplicates(r.resources.map(v=>v.id))||duplicates(r.resources.map(v=>v.identity))||duplicates(r.proofs.map(p=>p.kind)))return empty('duplicate-or-shared-identity');
 if(r.decisions.some(d=>!decisionIds.includes(d.id))||r.resources.some(v=>!resourceIds.includes(v.id)||v.environment!==r.environment)||r.proofs.some(p=>p.environment!==r.environment||p.commit!==r.commit))return empty('unexpected-or-cross-environment-evidence');
 const peer=record.safeParse(otherEnvironment);
 if(peer.success&&(peer.data.environment===r.environment||peer.data.resources.some(p=>r.resources.some(v=>v.identity===p.identity))))return empty('cross-environment-resource-reuse');
 const approvals=[r.provisioningApprovalRef,r.migrationApprovalRef,r.deploymentApprovalRef,r.activationApprovalRef].filter((v):v is string=>v!==null);
 if(duplicates(approvals))return empty('separate-approval-references-required');
 const policy=decisionIds.filter(id=>!r.decisions.some(d=>d.id===id&&d.reference!==null&&(d.status==='approved'||(d.status==='conditional'&&d.conditionsSatisfied))));
 const resources=resourceIds.filter(id=>!r.resources.some(v=>v.id===id&&v.status==='verified'));
 const complete=(kind:typeof proofKinds[number])=>r.proofs.some(p=>p.kind===kind&&p.status==='verified');
 const result:{stage:Stage;blockers:string[]}[]=[];
 for(const stage of stages){
  const blockers=stageProofs[stage].filter(k=>!complete(k)).map(k=>'proof:'+k);
  if(stage==='provisioning-review'){
   blockers.push(...policy.map(id=>'decision:'+id));
   if(!r.provisioningApprovalRef)blockers.push('approval:provisioning');
   if(r.environment==='production'&&(!peer.success||peer.data.environment!=='staging'||peer.data.expiresAt<=now||!r.stagingAcceptanceRef||!peer.data.proofs.some(p=>p.kind==='authenticated-browser'&&p.status==='verified'&&p.commit===peer.data.commit&&p.environment==='staging')))blockers.push('verified-staging-predecessor-required');
  }
  if(stage==='migration-review'){
   blockers.push(...resources.map(id=>'resource:'+id));
   if(!r.migrationApprovalRef)blockers.push('approval:migration');
  }
  if(stage==='deployment-review'&&!r.deploymentApprovalRef)blockers.push('approval:deployment');
  if(stage==='activation-review'&&!r.activationApprovalRef)blockers.push('approval:activation');
  if(result.some(v=>v.blockers.length))blockers.push('preceding-stage-blocked');
  result.push({stage,blockers});
 }
 return {status:result.every(v=>!v.blockers.length)?'attested-review-ready' as const:'blocked' as const,stages:result,executionAuthorized:false as const};
}
