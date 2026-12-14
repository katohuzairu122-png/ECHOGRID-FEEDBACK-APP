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
export const textEvidenceEnabled=(env:Bindings)=>env.ENVIRONMENT==='development'&&confidentialEnabled(env)&&env.GOV_OPS_TEXT_EVIDENCE_ENABLED==='true'&&!!env.GOV_OPS_TEXT_EVIDENCE_BUCKET;
export function validateEvidence(bytes:Uint8Array){
 if(!bytes.byteLength||bytes.byteLength>MAX_EVIDENCE_BYTES)throw invalid();
 let text:string;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{throw invalid();}
 if(!text.trim()||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufeff]/u.test(text))throw invalid();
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
export async function storeEvidence(db:Database,env:Bindings,actor:Reporter,id:string,request:Request){
 if(!textEvidenceEnabled(env)||!env.GOV_OPS_TEXT_EVIDENCE_BUCKET)throw missing();
 const bucket=env.GOV_OPS_TEXT_EVIDENCE_BUCKET;
 return db.transaction(async tx=>{
  const c=await tx.execute(sql`select id from gov_eng_complaints where id=${id}::uuid and reporter_kind=${actor.kind} and reporter_id=${actor.id}::uuid and status<>'resolved' for update`);
  if(!c.rows.length)throw missing();
  const bytes=await readEvidenceBody(request),checksum=await sha256Hex(bytes);
  let result:R2Object|null;
  try{result=await bucket.put(key(id),bytes,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'text/plain; charset=utf-8'},customMetadata:{sha256:checksum,complaintId:id.toLowerCase()}});}catch{throw unavailable();}
  if(!result)throw new AppError('An attachment already exists.',409,'EVIDENCE_EXISTS');
  return {size:bytes.byteLength,checksum,contentType:'text/plain'};
 });
}
export async function readEvidence(db:Database,env:Bindings,actor:Reporter|{kind:'reviewer';id:string},id:string){
 if(!textEvidenceEnabled(env)||!env.GOV_OPS_TEXT_EVIDENCE_BUCKET)throw missing();
 const bucket=env.GOV_OPS_TEXT_EVIDENCE_BUCKET;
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
  return {text:validateEvidence(bytes),size:bytes.byteLength,checksum:object.customMetadata.sha256};
 });
}
