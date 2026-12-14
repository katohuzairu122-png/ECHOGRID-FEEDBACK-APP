import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { createRepositories } from '../repositories';
import { AppError } from '../lib/errors';
import { hasIndependentReviewGrant, independentlyEligible } from './independent-review';
import type { AppealEnv } from './independent-review';
export const appealInput=z.strictObject({reason:z.enum(['decision_error','missing_evidence','conflict_of_interest'])});
export const appealDecisionInput=z.strictObject({outcome:z.enum(['upheld','review_required']),expectedRevision:z.literal(0)});
const missing=()=>new AppError('Appeal unavailable.',404,'NOT_FOUND');
const conflict=()=>new AppError('Appeal request conflict.',409,'SUPPORT_APPEAL_CONFLICT');
type AppealRow={id:string;caseId:string;reason:string;status:string;revision:number};
export async function submitCustomerAppeal(db:Database,customerId:string,caseId:string,input:z.infer<typeof appealInput>){
  const body=appealInput.parse(input);
  return db.transaction(async tx=>{
    const parent=await tx.execute(sql`select id from gov_eng_support_cases where id=${caseId}::uuid and source_kind='customer' and actor_id=${customerId}::uuid and status='resolved' for update`);
    if(!parent.rows.length)throw missing();
    const result=await tx.execute(sql`insert into gov_eng_support_appeals(case_id,reason) values(${caseId}::uuid,${body.reason}) on conflict(case_id) do nothing returning id,case_id as "caseId",reason,status,revision`);
    if(result.rows.length)return result.rows[0] as AppealRow;
    const prior=await tx.execute(sql`select id,case_id as "caseId",reason,status,revision from gov_eng_support_appeals where case_id=${caseId}::uuid and reason=${body.reason}`);
    if(!prior.rows.length)throw conflict();
    return prior.rows[0] as AppealRow;
  });
}
export async function ownCustomerAppeal(db:Database,customerId:string,caseId:string){
  const result=await db.execute(sql`select a.id,a.case_id as "caseId",a.reason,a.status,a.revision from gov_eng_support_appeals a join gov_eng_support_cases c on c.id=a.case_id where c.id=${caseId}::uuid and c.source_kind='customer' and c.actor_id=${customerId}::uuid`);
  if(!result.rows.length)throw missing();
  return result.rows[0] as AppealRow;
}
export async function decideCustomerAppeal(db:Database,env:AppealEnv,reviewerId:string,caseId:string,input:z.infer<typeof appealDecisionInput>){
  const body=appealDecisionInput.parse(input);
  if(!hasIndependentReviewGrant(env,reviewerId))throw missing();
  return db.transaction(async tx=>{
    const parent=await tx.execute(sql`select c.id,c.actor_id::text as "reporter",exists(select 1 from user_business_roles g where g.user_id=${reviewerId}::uuid and g.business_id=c.business_id and g.deleted_at is null) as "tenantConflict" from gov_eng_support_cases c where c.id=${caseId}::uuid and c.source_kind='customer' and c.status='resolved' for update of c`);
    const row=parent.rows[0] as {reporter:string;tenantConflict:boolean}|undefined;
    if(!row)throw missing();
    const prior=await tx.execute(sql`select actor_user_id::text as "reviewer" from audit_log where entity_type='support_case' and entity_id=${caseId}::uuid and action='support.case_transitioned'`);
    const reviewers=prior.rows.map(r=>typeof r.reviewer==='string'?r.reviewer:null);
    if(!independentlyEligible({reviewerId,priorReviewers:reviewers,tenantConflict:row.tenantConflict,reporterConflict:row.reporter===reviewerId}))throw missing();
    const updated=await tx.execute(sql`update gov_eng_support_appeals set status=${body.outcome},reviewed_by=${reviewerId}::uuid,reviewed_at=now(),revision=1 where case_id=${caseId}::uuid and status='submitted' and revision=${body.expectedRevision} returning id,case_id as "caseId",reason,status,revision`);
    const result=updated.rows[0] as AppealRow|undefined;
    if(!result)throw conflict();
    await createRepositories(tx).auditLog.record({actorUserId:reviewerId,action:'support.appeal_decided',entityType:'support_case',entityId:caseId,metadata:{outcome:body.outcome}});
    // Evidence only: never changes membership, sanctions, financial state or original case.
    return result;
  });
}
