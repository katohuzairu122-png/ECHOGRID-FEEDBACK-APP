import {sql} from 'drizzle-orm';
import type {Database,Db} from '../db/client';
import type {Bindings} from '../config/env';
import type {PlatformRole} from '../db/schema/users';
import {AppError} from '../lib/errors';
import {readVerifiedOfficialObject} from './official-media-storage';
import {prepareOfficialMedia} from './official-media-preflight';
import {OfficialAttachmentService,officialMediaEnabled,officialMediaPolicyVersion,officialMediaQuota,officialReservedBytes,ownDraft,assertAuthor} from './official-media-attachments';

type State='VALIDATING'|'UPLOADED'|'PROCESSING'|'MODERATION_PENDING'|'READY'|'REJECTED'|'FAILED';
type Job={id:string;revision_id:string;input_id:string;state:State;attempts:number;lease_id:string|null;lease_until:Date|null;uploaded_at:Date|null;attachment_id:string|null;error_code:string|null;cancelled_at:Date|null;author_user_id:string;content_digest:string;checksum:string;content_type:string;byte_size:number;handle:string;role:PlatformRole|null;duration_ms:number|null;output_size:number|null};
const absent=()=>new AppError('Not found.',404,'NOT_FOUND');
const conflict=()=>new AppError('Remove the existing media or refresh the draft.',409,'MEDIA_ATTACHMENT_CONFLICT');
const rawKey=(id:string)=>'official/input/'+id;
/** Raw input storage requires a separately configured retention policy reference. No default policy or deletion period. */
export const officialMediaJobsEnabled=(env:Bindings)=>officialMediaEnabled(env)&&!!officialMediaPolicyVersion(env)&&!!env.OFFICIAL_MEDIA_RETENTION_POLICY_VERSION?.trim();

const selectJob=sql`select j.*,m.author_user_id,m.content_digest,m.checksum,m.content_type,m.byte_size,p.handle,u.platform_role as role,
  a.duration_ms,a.byte_size as output_size
  from network_official_media_jobs j join network_official_media m on m.id=j.input_id
  join network_post_revisions r on r.id=j.revision_id join network_posts p on p.id=r.post_id
  join users u on u.id=m.author_user_id and u.status='active'
  left join network_official_attachments a on a.id=j.attachment_id`;
async function byId(db:Db,id:string):Promise<Job|undefined>{
  return (await db.execute(sql`${selectJob} where j.id=${id}::uuid`)).rows[0] as Job|undefined;
}
async function active(db:Db,revision:string):Promise<Job|undefined>{
  return (await db.execute(sql`${selectJob} where j.revision_id=${revision}::uuid and j.cancelled_at is null`)).rows[0] as Job|undefined;
}
const publicJob=(j:Job)=>({id:j.attachment_id??j.id,jobId:j.id,state:j.state,contentType:j.content_type,stored:j.state==='READY',durationMs:j.duration_ms,byteSize:j.output_size??j.byte_size,
  canRetry:j.uploaded_at!==null&&j.attempts<3&&(['UPLOADED','FAILED'].includes(j.state)||(['PROCESSING','MODERATION_PENDING'].includes(j.state)&&j.lease_until!==null&&new Date(j.lease_until).getTime()<=Date.now())),errorCode:j.error_code});
async function event(db:Db,job:Job,action:string,code?:string){
  await db.execute(sql`insert into audit_log(actor_user_id,action,entity_type,entity_id,metadata)
    values(${job.author_user_id}::uuid,${action},'network_official_media_job',${job.id}::uuid,${JSON.stringify({...(code?{code}:{}),attempt:job.attempts})}::jsonb)`);
}
async function enqueue(env:Bindings,id:string,delaySeconds?:number){
  // DB reservation exists before enqueue; a lost enqueue can be recovered from the author retry action.
  await env.JOBS.send({type:'process_official_media',jobId:id},delaySeconds===undefined?undefined:{delaySeconds});
}
export class OfficialMediaJobService{
  constructor(private db:Database,private env:Bindings){}
  async get(handle:string,actor:string){
    const draft=await ownDraft(this.db,handle,actor,false);
    const j=await active(this.db,draft.revision_id);
    return j?publicJob(j):new OfficialAttachmentService(this.db,this.env).get(handle,actor);
  }
  async start(handle:string,actor:string,role:PlatformRole,request:Request){
    if(!officialMediaJobsEnabled(this.env))throw absent();
    const draft=await ownDraft(this.db,handle,actor,false);
    const prepared=await prepareOfficialMedia(request);
    const {bytes,verdict}=prepared;
    const reservation=await this.db.transaction(async tx=>{
      await assertAuthor(tx,actor,role);
      const current=await ownDraft(tx,handle,actor,true);
      if(current.revision_id!==draft.revision_id||current.content_digest!==draft.content_digest)throw conflict();
      const existing=await active(tx,current.revision_id);
      if(existing){if(existing.checksum!==verdict.sha256)throw conflict();return {job:existing,created:false};}
      if((await tx.execute(sql`select 1 from network_official_attachments where revision_id=${draft.revision_id}::uuid and detached_at is null`)).rows.length)throw conflict();
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('official-media-storage-quota'))`);
      if(await officialReservedBytes(tx)+BigInt(bytes.byteLength)>BigInt(officialMediaQuota(this.env)!))throw new AppError('Official media storage limit reached.',409,'MEDIA_QUOTA_REACHED');
      await tx.execute(sql`insert into network_official_media(revision_id,author_user_id,content_digest,checksum,content_type,byte_size)
        values(${draft.revision_id}::uuid,${actor}::uuid,${draft.content_digest},${verdict.sha256},${verdict.contentType},${bytes.byteLength}) on conflict do nothing`);
      const input=(await tx.execute(sql`select id from network_official_media where revision_id=${draft.revision_id}::uuid and author_user_id=${actor}::uuid and content_digest=${draft.content_digest} and checksum=${verdict.sha256}`)).rows[0] as {id:string};
      const created=(await tx.execute(sql`insert into network_official_media_jobs(revision_id,input_id) values(${draft.revision_id}::uuid,${input.id}::uuid) returning id`)).rows[0] as {id:string};
      const job=(await byId(tx,created.id))!;
      await event(tx,job,'network.official_media_reserved');
      return {job,created:true};
    });
    const {job,created}=reservation;
    if(!created)return publicJob(job);
    try{
      await this.env.OFFICIAL_MEDIA_BUCKET!.put(rawKey(job.id),bytes,{httpMetadata:{contentType:verdict.contentType},customMetadata:{sha256:verdict.sha256}});
    }catch{
      await this.db.transaction(async tx=>{
        await ownDraft(tx,handle,actor,true);
        const current=await byId(tx,job.id);
        if(current?.state==='VALIDATING'&&!current.cancelled_at){
          await tx.execute(sql`update network_official_media_jobs set state='FAILED',error_code='STORAGE_FAILED',updated_at=now() where id=${job.id}::uuid`);
          await event(tx,current,'network.official_media_failed','STORAGE_FAILED');
        }
      });
      return publicJob((await byId(this.db,job.id))!);
    }
    const confirmed=await this.db.transaction(async tx=>{
      await assertAuthor(tx,actor,role);
      await ownDraft(tx,handle,actor,true);
      const current=await byId(tx,job.id);
      if(!current||current.cancelled_at||current.state!=='VALIDATING')throw conflict();
      await tx.execute(sql`update network_official_media_jobs set state='UPLOADED',uploaded_at=now(),updated_at=now() where id=${job.id}::uuid`);
      await event(tx,current,'network.official_media_uploaded');
      return (await byId(tx,job.id))!;
    });
    try{await enqueue(this.env,job.id);}catch{/* UPLOADED remains durable; retry may enqueue again. */}
    return publicJob(confirmed);
  }
  async retry(handle:string,actor:string,role:PlatformRole){
    if(!officialMediaJobsEnabled(this.env))throw absent();
    const j=await this.db.transaction(async tx=>{
      await assertAuthor(tx,actor,role);
      const draft=await ownDraft(tx,handle,actor,true);
      const row=await active(tx,draft.revision_id);
      if(!row||!publicJob(row).canRetry)throw conflict();
      await event(tx,row,'network.official_media_retry_requested');
      return row;
    });
    await enqueue(this.env,j.id);
    return publicJob(j);
  }
  async process(id:string){
    if(!officialMediaJobsEnabled(this.env))return;
    const first=await byId(this.db,id);
    if(!first||first.cancelled_at||!first.role||!first.uploaded_at||['READY','REJECTED','VALIDATING'].includes(first.state))return;
    const leaseId=crypto.randomUUID();
    const claimed=await this.db.transaction(async tx=>{
      await assertAuthor(tx,first.author_user_id,first.role!);
      const draft=await ownDraft(tx,first.handle,first.author_user_id,true);
      const j=await byId(tx,id);
      if(!j||j.cancelled_at||j.revision_id!==draft.revision_id||j.content_digest!==draft.content_digest||!j.uploaded_at||['READY','REJECTED','VALIDATING'].includes(j.state))return null;
      const leased=['PROCESSING','MODERATION_PENDING'].includes(j.state);
      if(leased&&j.lease_until&&new Date(j.lease_until).getTime()>Date.now())throw new Error('MEDIA_LEASE_BUSY');
      if(j.attempts>=3){
        if(leased)await tx.execute(sql`update network_official_media_jobs set state='FAILED',error_code='ATTEMPTS_EXHAUSTED',lease_id=null,lease_until=null,updated_at=now() where id=${id}::uuid`);
        return null;
      }
      // Recover any unconfirmed output reservation from a previous failed/crashed attempt; quota is retained until approved cleanup.
      await tx.execute(sql`update network_official_attachments set detached_at=now() where revision_id=${draft.revision_id}::uuid and detached_at is null and stored_at is null`);
      await tx.execute(sql`update network_official_media_jobs set state='PROCESSING',attempts=attempts+1,lease_id=${leaseId}::uuid,lease_until=now()+interval '180 seconds',error_code=null,updated_at=now() where id=${id}::uuid`);
      const next=(await byId(tx,id))!;
      await event(tx,next,'network.official_media_processing');
      return next;
    });
    if(!claimed)return;
    try{
      const bytes=await readVerifiedOfficialObject(this.env.OFFICIAL_MEDIA_BUCKET!,rawKey(id),{
        checksum:claimed.checksum,contentType:claimed.content_type,byteSize:claimed.byte_size,
      });
      if(!bytes)throw new AppError('Input integrity or storage unavailable.',503,'MEDIA_UNAVAILABLE');
      await new OfficialAttachmentService(this.db,this.env).attach(claimed.handle,claimed.author_user_id,claimed.role!,new Request('https://official-media.internal/input',{method:'POST',body:bytes as unknown as BodyInit,headers:{'Content-Type':claimed.content_type}}),{id,leaseId});
    }catch(error){
      const code=error instanceof AppError&&['MEDIA_SCREENING_NOT_PASSED','MEDIA_PROCESSING_INVALID','MEDIA_QUOTA_REACHED','MEDIA_UNAVAILABLE','MEDIA_PROCESSING_UNAVAILABLE','MEDIA_MODERATION_PENDING','PLATFORM_PERMISSION_DENIED'].includes(error.code)?error.code:'MEDIA_PROCESSING_UNAVAILABLE';
      const rejected=['MEDIA_SCREENING_NOT_PASSED','MEDIA_PROCESSING_INVALID'].includes(code);
      const shouldPoll=await this.db.transaction(async tx=>{
        // A cancellation or changed post is terminal: never resurrect it.
        const j=await byId(tx,id);
        if(!j||j.cancelled_at||j.lease_id!==leaseId)return false;
        await ownDraft(tx,j.handle,j.author_user_id,true);
        const current=await byId(tx,id);
        if(!current||current.cancelled_at||current.lease_id!==leaseId)return false;
        if(code==='MEDIA_MODERATION_PENDING'&&current.state==='MODERATION_PENDING'&&current.attempts<3){
          // Retain the durable pending state and lease fence. The next delivery reclaims only
          // after expiry; the provider must use the exact output hash/policy idempotency token.
          await event(tx,current,'network.official_media_provider_pending',code);
          return true;
        }
        const terminalCode=code==='MEDIA_MODERATION_PENDING'?'MEDIA_MODERATION_TIMEOUT':code;
        await tx.execute(sql`update network_official_media_jobs set state=${rejected?'REJECTED':'FAILED'},error_code=${terminalCode},lease_id=null,lease_until=null,updated_at=now() where id=${id}::uuid`);
        await event(tx,current,'network.official_media_failed',terminalCode);
        return false;
      });
      if(shouldPoll){
        // Delay beyond the 180-second lease. Lost enqueue leaves a durable recoverable
        // MODERATION_PENDING row; the author can retry after lease expiry.
        try{await enqueue(this.env,id,180);}catch{/* no publication or premature approval */}
      }
    }
  }
}
