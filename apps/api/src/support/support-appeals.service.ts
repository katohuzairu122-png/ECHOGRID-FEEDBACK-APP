import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import {recordSupportAudit} from './support-audit';
import { AppError } from '../lib/errors';
import { hasIndependentReviewGrant, independentlyEligible } from './independent-review';
import type { AppealEnv } from './independent-review';
import {relatedIdentities,identitySqlList,hasIdentityConflict} from './identity-conflicts';
export const appealInput=z.strictObject({reason:z.enum(['decision_error','missing_evidence','conflict_of_interest'])});
export const appealDecisionInput=z.strictObject({outcome:z.enum(['upheld','review_required']),expectedRevision:z.literal(0)});
const missing=()=>new AppError('Appeal unavailable.',404,'NOT_FOUND');
const conflict=()=>new AppError('Appeal request conflict.',409,'SUPPORT_APPEAL_CONFLICT');
type AppealRow={id:string;caseId:string;reason:string;status:string;revision:number};
type Reporter={kind:'customer';id:string}|{kind:'business';id:string;businessId:string};
const owns=(actor:Reporter)=>sql`c.source_kind=${actor.kind} and c.actor_id=${actor.id}::uuid and (${actor.kind}='customer' or (c.business_id=${actor.kind==='business'?actor.businessId:null}::uuid and exists(select 1 from user_business_roles g join roles r on r.id=g.role_id where g.user_id=${actor.id}::uuid and g.business_id=c.business_id and g.branch_id is null and g.deleted_at is null and r.business_id=g.business_id and r.is_system and r.name='Owner' and not r.is_deleted)))`;
export async function submitAppeal(db:Database,actor:Reporter,caseId:string,input:z.infer<typeof appealInput>){
  const body=appealInput.parse(input);
  return db.transaction(async tx=>{
    const parent=await tx.execute(sql`select c.id from gov_eng_support_cases c where c.id=${caseId}::uuid and ${owns(actor)} and c.status='resolved' for update of c`);
    if(!parent.rows.length)throw missing();
    const result=await tx.execute(sql`insert into gov_eng_support_appeals(case_id,reason) values(${caseId}::uuid,${body.reason}) on conflict(case_id) do nothing returning id,case_id as "caseId",reason,status,revision`);
    if(result.rows.length)return result.rows[0] as AppealRow;
    const prior=await tx.execute(sql`select id,case_id as "caseId",reason,status,revision from gov_eng_support_appeals where case_id=${caseId}::uuid and reason=${body.reason}`);
    if(!prior.rows.length)throw conflict();
    return prior.rows[0] as AppealRow;
  });
}
export async function ownAppeal(db:Database,actor:Reporter,caseId:string){
  const result=await db.execute(sql`select a.id,a.case_id as "caseId",a.reason,a.status,a.revision from gov_eng_support_appeals a join gov_eng_support_cases c on c.id=a.case_id where c.id=${caseId}::uuid and ${owns(actor)}`);
  if(!result.rows.length)throw missing();
  return result.rows[0] as AppealRow;
}
export const submitCustomerAppeal=(db:Database,customerId:string,caseId:string,input:z.infer<typeof appealInput>)=>submitAppeal(db,{kind:'customer',id:customerId},caseId,input);
export const ownCustomerAppeal=(db:Database,customerId:string,caseId:string)=>ownAppeal(db,{kind:'customer',id:customerId},caseId);
// Only independent reviewers may discover submitted appeals. Missing original decision evidence denies visibility.
export async function listIndependentAppeals(db:Database,env:AppealEnv,reviewerId:string){
  const related=relatedIdentities(env,reviewerId);
  if(!hasIndependentReviewGrant(env,reviewerId)||!related)throw missing();
  return db.transaction(async tx=>{
    const rows=await tx.execute(sql`select a.id,a.case_id as "caseId",a.reason,a.status,a.revision from gov_eng_support_appeals a join gov_eng_support_cases c on c.id=a.case_id
      where a.status='submitted' and c.status='resolved' and c.actor_id not in (${identitySqlList(related)})
      and not exists(select 1 from user_business_roles g where g.user_id in (${identitySqlList(related)}) and g.business_id=c.business_id and g.deleted_at is null)
      and (select count(*) from gov_eng_support_audit l where l.entity_type='support_case' and l.entity_id=c.id and l.action='support.case_transitioned')=c.revision
      and not exists(select 1 from gov_eng_support_audit l where l.entity_type='support_case' and l.entity_id=c.id and l.action='support.case_transitioned' and (l.actor_user_id is null or l.actor_user_id in (${identitySqlList(related)})))
      order by a.created_at,a.id limit 50`);
    await recordSupportAudit(tx,{actorUserId:reviewerId,action:'support.appeal_queue_viewed',entityType:'support_appeal',metadata:{resultCount:rows.rows.length}});
    return rows.rows;
  });
}
export async function decideCustomerAppeal(db:Database,env:AppealEnv,reviewerId:string,caseId:string,input:z.infer<typeof appealDecisionInput>){
  const body=appealDecisionInput.parse(input),related=relatedIdentities(env,reviewerId);
  if(!hasIndependentReviewGrant(env,reviewerId)||!related)throw missing();
  return db.transaction(async tx=>{
    const parent=await tx.execute(sql`select c.id,c.revision,c.actor_id::text as "reporter",exists(select 1 from user_business_roles g where g.user_id in (${identitySqlList(related)}) and g.business_id=c.business_id and g.deleted_at is null) as "tenantConflict" from gov_eng_support_cases c where c.id=${caseId}::uuid and c.status='resolved' for update of c`);
    const row=parent.rows[0] as {reporter:string;tenantConflict:boolean;revision:number}|undefined;
    if(!row)throw missing();
    const prior=await tx.execute(sql`select actor_user_id::text as "reviewer" from gov_eng_support_audit where entity_type='support_case' and entity_id=${caseId}::uuid and action='support.case_transitioned'`);
    const reviewers=prior.rows.map(r=>typeof r.reviewer==='string'?r.reviewer:null);
    if(reviewers.length!==row.revision||hasIdentityConflict(env,reviewerId,row.reporter,...reviewers.filter((v):v is string=>v!==null))||!independentlyEligible({reviewerId,priorReviewers:reviewers,tenantConflict:row.tenantConflict,reporterConflict:row.reporter===reviewerId}))throw missing();
    const updated=await tx.execute(sql`update gov_eng_support_appeals set status=${body.outcome},reviewed_by=${reviewerId}::uuid,reviewed_at=now(),revision=1 where case_id=${caseId}::uuid and status='submitted' and revision=${body.expectedRevision} returning id,case_id as "caseId",reason,status,revision`);
    const result=updated.rows[0] as AppealRow|undefined;
    if(!result)throw conflict();
    await recordSupportAudit(tx,{actorUserId:reviewerId,action:'support.appeal_decided',entityType:'support_case',entityId:caseId,metadata:{outcome:body.outcome}});
    // Evidence only: never changes membership, sanctions, financial state or original case.
    return result;
  });
}
