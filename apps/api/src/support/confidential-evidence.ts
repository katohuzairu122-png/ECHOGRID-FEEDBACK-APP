/** GOV-OPS-FINAL-01: one immutable UTF-8 text attachment per complaint.
 * No binary documents, URLs, public storage or live activation. The isolated
 * R2 binding and retention/erasure decisions must be approved separately.
 */
import {sql} from 'drizzle-orm';
import {AppError} from '../lib/errors';
import type {Bindings} from '../config/env';
import type {Database} from '../db/client';
import {sha256Hex} from '../assets/asset-store';
import {confidentialEnabled,confidentialGrant} from './confidential-policy';
import type {Reporter} from './confidential.service';
import {hasIdentityConflict} from './identity-conflicts';
export const MAX_EVIDENCE_BYTES=16*1024;
const missing=()=>new AppError('Evidence unavailable.',404,'NOT_FOUND');
const unavailable=()=>new AppError('Evidence service unavailable.',503,'EVIDENCE_UNAVAILABLE');
const invalid=()=>new AppError('Only bounded UTF-8 plain text is accepted.',400,'INVALID_EVIDENCE');
export const textEvidenceEnabled=(env:Bindings)=>env.ENVIRONMENT==='development'&&confidentialEnabled(env)&&env.GOV_OPS_TEXT_EVIDENCE_ENABLED==='true'&&!!env.GOV_OPS_TEXT_EVIDENCE_BUCKET&&typeof env.GOV_OPS_EVIDENCE_AUDIT_KEY==='string'&&env.GOV_OPS_EVIDENCE_AUDIT_KEY.length>=32&&env.GOV_OPS_EVIDENCE_AUDIT_KEY.length<=512;
export function validateEvidence(bytes:Uint8Array){
 if(!bytes.byteLength||bytes.byteLength>MAX_EVIDENCE_BYTES)throw invalid();
 let text:string;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{throw invalid();}
 if(!text.trim()||Array.from(text).some(c=>{const n=c.codePointAt(0)??0;return (n<32&&n!==9&&n!==10&&n!==13)||n===127||n===0xfeff;}))throw invalid();
 return text;
}
export async function readEvidenceBody(request:Request){
 if(request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()!=='text/plain'||!request.body)throw invalid();
 const declared=request.headers.get('content-length');if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_EVIDENCE_BYTES))throw invalid();
 const reader=request.body.getReader();const parts:Uint8Array[]=[];let count=0;
 try{while(true){const item=await reader.read();if(item.done)break;count+=item.value.byteLength;if(count>MAX_EVIDENCE_BYTES){await reader.cancel();throw invalid();}parts.push(item.value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(count);let pos=0;for(const part of parts){bytes.set(part,pos);pos+=part.byteLength;}validateEvidence(bytes);return bytes;
}
const key=(id:string)=>'governance/v1/'+id.toLowerCase()+'/text';
type CaseRow={reporter:string;target:string;assignedTo:string|null;status:string};
/** Private append-only access attempt evidence, not a tamper-proof external audit.
 * The R2 event stores no text, filename, token, address or raw actor identity. */
async function auditAttempt(bucket:R2Bucket,secret:string,actor:{kind:string;id:string},id:string,action:'attach'|'read'){
 try{
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=new Uint8Array(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(actor.kind+':'+actor.id.toLowerCase())));
  const digest=Array.from(sig,b=>b.toString(16).padStart(2,'0')).join('');
  const eventId=crypto.randomUUID(),body=JSON.stringify({version:1,id:eventId,caseId:id.toLowerCase(),actorKind:actor.kind,actorDigest:digest,action,occurredAt:new Date().toISOString()});
  const result=await bucket.put('governance-audit/v1/'+eventId,new TextEncoder().encode(body),{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
  if(!result)throw unavailable();
 }catch{throw unavailable();}
}
export async function storeEvidence(db:Database,env:Bindings,actor:Reporter,id:string,request:Request){
 if(!textEvidenceEnabled(env)||!env.GOV_OPS_TEXT_EVIDENCE_BUCKET)throw missing();
 const bucket=env.GOV_OPS_TEXT_EVIDENCE_BUCKET,secret=env.GOV_OPS_EVIDENCE_AUDIT_KEY;
 if(!secret)throw missing();
 const bytes=await readEvidenceBody(request),checksum=await sha256Hex(bytes);
 return db.transaction(async tx=>{
  const c=await tx.execute(sql`select id from gov_eng_complaints where id=${id}::uuid and reporter_kind=${actor.kind} and reporter_id=${actor.id}::uuid and status<>'resolved' for update`);
  if(!c.rows.length)throw missing();
  await auditAttempt(bucket,secret,actor,id,'attach');
  let result:R2Object|null;
  try{result=await bucket.put(key(id),bytes,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'text/plain; charset=utf-8'},customMetadata:{sha256:checksum,complaintId:id.toLowerCase()}});}catch{throw unavailable();}
  if(!result)throw new AppError('An attachment already exists.',409,'EVIDENCE_EXISTS');
  return {size:bytes.byteLength,checksum,contentType:'text/plain'};
 });
}
export async function readEvidence(db:Database,env:Bindings,actor:Reporter|{kind:'reviewer';id:string},id:string){
 if(!textEvidenceEnabled(env)||!env.GOV_OPS_TEXT_EVIDENCE_BUCKET)throw missing();
 const bucket=env.GOV_OPS_TEXT_EVIDENCE_BUCKET,secret=env.GOV_OPS_EVIDENCE_AUDIT_KEY;if(!secret)throw missing();
 return db.transaction(async tx=>{
  if(actor.kind==='reviewer'){
   if(!confidentialGrant(env,actor.id,'complaint:review'))throw missing();
   const c=(await tx.execute(sql`select reporter_id::text as reporter,target_user_id::text as target,assigned_to::text as "assignedTo",status from gov_eng_complaints where id=${id}::uuid for share`)).rows[0] as CaseRow|undefined;
   if(!c||c.assignedTo!==actor.id||c.status==='resolved'||hasIdentityConflict(env,actor.id,c.reporter,c.target))throw missing();
  }else{
   const c=await tx.execute(sql`select id from gov_eng_complaints where id=${id}::uuid and reporter_kind=${actor.kind} and reporter_id=${actor.id}::uuid for share`);if(!c.rows.length)throw missing();
  }
  let object:R2ObjectBody|null;try{object=await bucket.get(key(id));}catch{throw unavailable();}
  if(!object)throw missing();
  if(object.size<1||object.size>MAX_EVIDENCE_BYTES||object.customMetadata?.complaintId!==id.toLowerCase()||!object.customMetadata?.sha256)throw unavailable();
  const bytes=new Uint8Array(await object.arrayBuffer().catch(()=>{throw unavailable();}));
  if(bytes.byteLength!==object.size||await sha256Hex(bytes)!==object.customMetadata.sha256)throw unavailable();
  const text=validateEvidence(bytes);
  await auditAttempt(bucket,secret,actor,id,'read');
  return {text,size:bytes.byteLength,checksum:object.customMetadata.sha256};
 });
}
