import {sql} from 'drizzle-orm';
import type {Database} from '../db/client';
import {AppError} from '../lib/errors';
import {complaintInput,assignmentInput,decisionInput,confidentialGrant,noComplaintConflict} from './confidential-policy';
import type {ConfidentialEnv} from './confidential-policy';
import type {z} from 'zod';
import {hasIdentityConflict,relatedIdentities,identitySqlList,mappedStaff} from './identity-conflicts';
import type {IdentityEnv} from './identity-conflicts';
const missing=()=>new AppError('Complaint unavailable.',404,'NOT_FOUND');
const conflict=()=>new AppError('Complaint revision conflict.',409,'COMPLAINT_CONFLICT');
export type Reporter={kind:'customer'|'staff';id:string};
type Row={id:string;reporter:string;target:string;status:string;revision:number;assignedTo:string|null;outcome:string|null};
export async function reportComplaint(db:Database,actor:Reporter,input:z.infer<typeof complaintInput>,env:IdentityEnv={ENVIRONMENT:'development'}){
 const b=complaintInput.parse(input);
 if((actor.kind==='staff'&&actor.id.toLowerCase()===b.targetUserId.toLowerCase())||!mappedStaff(env,b.targetUserId,b.targetKind==='engineering')||hasIdentityConflict(env,b.targetUserId,actor.id))throw missing();
 return db.transaction(async tx=>{
  // Engineering targets require a private, reviewed staff-to-engineering identity attestation.
  const target=await tx.execute(sql`select 1 from users where id=${b.targetUserId}::uuid and status='active' and not is_deleted and managed_business_id is null and (${b.targetKind}='engineering' or platform_role='admin')`);
  if(!target.rows.length)throw missing();
  const result=await tx.execute(sql`insert into gov_eng_complaints(reporter_kind,reporter_id,request_id,target_user_id,target_kind,reason,evidence_ref) values(${actor.kind},${actor.id}::uuid,${b.requestId}::uuid,${b.targetUserId}::uuid,${b.targetKind},${b.reason},${b.evidenceRef??null}::uuid) on conflict(reporter_kind,reporter_id,request_id) do nothing returning id,status,revision`);
  const row=result.rows[0] as {id:string;status:string;revision:number}|undefined;
  if(row){await tx.execute(sql`insert into gov_eng_complaint_events(complaint_id,revision,actor_id,action,status) values(${row.id}::uuid,0,${actor.id}::uuid,'submitted','open')`);return row;}
  const old=await tx.execute(sql`select id,status,revision from gov_eng_complaints where reporter_kind=${actor.kind} and reporter_id=${actor.id}::uuid and request_id=${b.requestId}::uuid and target_user_id=${b.targetUserId}::uuid and target_kind=${b.targetKind} and reason=${b.reason} and evidence_ref is not distinct from ${b.evidenceRef??null}::uuid`);
  if(!old.rows.length)throw conflict();return old.rows[0];
 });
}
export async function ownComplaints(db:Database,actor:Reporter){
 const rows=await db.execute(sql`select id,target_kind as "targetKind",reason,status,revision,outcome,created_at as "createdAt",updated_at as "updatedAt" from gov_eng_complaints where reporter_kind=${actor.kind} and reporter_id=${actor.id}::uuid order by created_at desc,id desc limit 50`);return rows.rows;
}
export async function ownComplaintHistory(db:Database,actor:Reporter,id:string){
 const rows=await db.execute(sql`select e.revision,e.action,e.status,e.outcome,e.created_at as "createdAt" from gov_eng_complaint_events e join gov_eng_complaints c on c.id=e.complaint_id where c.id=${id}::uuid and c.reporter_kind=${actor.kind} and c.reporter_id=${actor.id}::uuid order by e.revision limit 101`);
 if(!rows.rows.length)throw missing();return rows.rows;
}
export async function reviewComplaints(db:Database,env:ConfidentialEnv,actor:string){
 const assign=confidentialGrant(env,actor,'complaint:assign'),review=confidentialGrant(env,actor,'complaint:review'),related=relatedIdentities(env,actor);if((!assign&&!review)||!related)throw missing();
 const rows=await db.execute(sql`select id,target_kind as "targetKind",target_user_id as "targetUserId",reason,evidence_ref as "reportedEvidenceRef",status,revision,assigned_to as "assignedTo",outcome,${assign} as "canAssign",(${review} and assigned_to=${actor}::uuid) as "canReview" from gov_eng_complaints where reporter_id not in (${identitySqlList(related)}) and target_user_id not in (${identitySqlList(related)}) and status<>'resolved' and (${assign} or (${review} and assigned_to=${actor}::uuid)) order by created_at,id limit 50`);return rows.rows;
}
export async function assignComplaint(db:Database,env:ConfidentialEnv,actor:string,input:z.infer<typeof assignmentInput>){
 const b=assignmentInput.parse(input);if(!confidentialGrant(env,actor,'complaint:assign')||!confidentialGrant(env,b.assignee,'complaint:review')||hasIdentityConflict(env,actor,b.assignee))throw missing();
 return db.transaction(async tx=>{
  const row=(await tx.execute(sql`select id,reporter_id::text as reporter,target_user_id::text as target,status,revision,assigned_to::text as "assignedTo",outcome from gov_eng_complaints where id=${b.id}::uuid for update`)).rows[0] as Row|undefined;
  if(!row||!noComplaintConflict(actor,row.reporter,row.target)||!noComplaintConflict(b.assignee,row.reporter,row.target)||hasIdentityConflict(env,actor,row.reporter,row.target)||hasIdentityConflict(env,b.assignee,row.reporter,row.target))throw missing();
  if(row.revision!==b.expectedRevision||row.status==='resolved'||row.assignedTo===b.assignee)throw conflict();
  const active=await tx.execute(sql`select 1 from users where id=${b.assignee}::uuid and status='active' and not is_deleted and managed_business_id is null`);if(!active.rows.length)throw missing();
  const updated=(await tx.execute(sql`update gov_eng_complaints set assigned_to=${b.assignee}::uuid,status='assigned',revision=revision+1,updated_at=now() where id=${b.id}::uuid and revision=${b.expectedRevision} returning id,status,revision`)).rows[0] as {id:string;status:string;revision:number}|undefined;if(!updated)throw conflict();
  await tx.execute(sql`insert into gov_eng_complaint_events(complaint_id,revision,actor_id,action,status,assigned_to) values(${b.id}::uuid,${updated.revision},${actor}::uuid,${row.status==='open'?'assigned':'reassigned'},'assigned',${b.assignee}::uuid)`);return updated;
 });
}
export async function advanceComplaint(db:Database,env:ConfidentialEnv,actor:string,input:z.infer<typeof decisionInput>){
 const b=decisionInput.parse(input);if(!confidentialGrant(env,actor,'complaint:review'))throw missing();
 return db.transaction(async tx=>{
  const row=(await tx.execute(sql`select id,reporter_id::text as reporter,target_user_id::text as target,status,revision,assigned_to::text as "assignedTo",outcome from gov_eng_complaints where id=${b.id}::uuid for update`)).rows[0] as Row|undefined;
  if(!row||row.assignedTo!==actor||!noComplaintConflict(actor,row.reporter,row.target)||hasIdentityConflict(env,actor,row.reporter,row.target))throw missing();
  if(row.revision!==b.expectedRevision||!((row.status==='assigned'&&b.next==='investigating')||(row.status==='investigating'&&b.next==='resolved')))throw conflict();
  const updated=(await tx.execute(sql`update gov_eng_complaints set status=${b.next},revision=revision+1,outcome=${b.outcome??null},updated_at=now() where id=${b.id}::uuid and revision=${b.expectedRevision} returning id,status,revision,outcome`)).rows[0] as {id:string;status:string;revision:number}|undefined;if(!updated)throw conflict();
  await tx.execute(sql`insert into gov_eng_complaint_events(complaint_id,revision,actor_id,action,status,assigned_to,outcome) values(${b.id}::uuid,${updated.revision},${actor}::uuid,${b.next},${b.next},${actor}::uuid,${b.outcome??null})`);return updated;
 });
}
export async function listTechnicalHandoffs(db:Database,env:ConfidentialEnv,actor:string){
 const related=relatedIdentities(env,actor);if(!confidentialGrant(env,actor,'incident:read')||!related)throw missing();
 const result=await db.execute(sql`select id as "caseId",trace_id as "reportedTraceId",false as "traceVerified",revision from gov_eng_support_cases where category='technical_issue' and status='escalated' and actor_id not in (${identitySqlList(related)}) and not exists(select 1 from user_business_roles g where g.user_id in (${identitySqlList(related)}) and g.business_id=gov_eng_support_cases.business_id and g.deleted_at is null) order by updated_at,id limit 50`);return result.rows;
}

/** In-app updates only; no delivery of complaint content to general notifications or email. */
export async function ownComplaintUpdates(db:Database,actor:Reporter){
 const rows=await db.execute(sql`select c.id as "complaintId",e.revision,e.action,e.status,e.outcome,e.created_at as "createdAt" from gov_eng_complaint_events e join gov_eng_complaints c on c.id=e.complaint_id where c.reporter_kind=${actor.kind} and c.reporter_id=${actor.id}::uuid order by e.created_at desc,c.id desc,e.revision desc limit 50`);return rows.rows;
}
