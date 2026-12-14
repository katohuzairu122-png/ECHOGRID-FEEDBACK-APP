import type {Bindings} from '../config/env';
import {z} from 'zod';
import {liveGovernanceEnabled} from './ops-runtime';
import type {GovernanceRuntimeEnv} from './ops-runtime';
import {mappedStaff,readIdentityGroups} from './identity-conflicts';
import type {IdentityEnv} from './identity-conflicts';
export type ConfidentialEnv=GovernanceRuntimeEnv & IdentityEnv & Pick<Bindings,'ENVIRONMENT'|'GOV_OPS_CONFIDENTIAL_ENABLED'|'GOV_OPS_REVIEW_GRANTS'>;
export const confidentialEnabled=(env:ConfidentialEnv)=>(env.ENVIRONMENT==='development'&&env.GOV_OPS_CONFIDENTIAL_ENABLED==='true')||(liveGovernanceEnabled(env,'confidential')&&readIdentityGroups(env)!==null);
export const complaintInput=z.strictObject({requestId:z.uuid(),targetUserId:z.uuid(),targetKind:z.enum(['platform_admin','engineering']),reason:z.enum(['abuse_of_authority','conflict_of_interest','security_concern','other']),evidenceRef:z.uuid().optional()});
export const assignmentInput=z.strictObject({id:z.uuid(),assignee:z.uuid(),expectedRevision:z.number().int().min(0).max(99)});
export const decisionInput=z.strictObject({id:z.uuid(),next:z.enum(['investigating','resolved']),expectedRevision:z.number().int().min(1).max(99),outcome:z.enum(['substantiated','not_substantiated','further_review']).optional()}).refine(v=>(v.next==='resolved')===!!v.outcome);
const grant=z.strictObject({userId:z.uuid(),scope:z.enum(['complaint:assign','complaint:review','incident:read']),expiresAt:z.number().int().positive(),revoked:z.boolean()});
export type Scope=z.infer<typeof grant>['scope'];
export function confidentialGrant(env:ConfidentialEnv,id:string,scope:Scope,now=Math.floor(Date.now()/1000)){
 if(!confidentialEnabled(env)||!mappedStaff(env,id)||!env.GOV_OPS_REVIEW_GRANTS||env.GOV_OPS_REVIEW_GRANTS.length>32768)return false;
 try{const rows=z.array(grant).max(100).parse(JSON.parse(env.GOV_OPS_REVIEW_GRANTS));const keys=rows.map(r=>r.userId.toLowerCase()+':'+r.scope);if(new Set(keys).size!==keys.length)return false;return rows.some(r=>r.userId.toLowerCase()===id.toLowerCase()&&r.scope===scope&&!r.revoked&&r.expiresAt>now);}catch{return false;}
}
export function noComplaintConflict(actor:string,reporter:string,target:string){return actor.toLowerCase()!==reporter.toLowerCase()&&actor.toLowerCase()!==target.toLowerCase();}
