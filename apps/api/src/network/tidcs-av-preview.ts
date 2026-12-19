/** Actual host service: current draft + database-resolved author on every operation. */
import type { Bindings } from '../config/env';
import type { Database } from '../db/client';
import type { PlatformRole } from '../db/schema/users';
import { ownDraft, assertAuthor } from './official-media-attachments';
import { missing, boundedCandidate, storeCandidate, checked, candidateSummary, candidateResponse, type Scope, type CandidateBucket } from './tidcs-av-wire';
export type { CandidateBucket } from './tidcs-av-wire';
export function tidcsAvEnabled(env: Bindings):boolean {
  return env.ENVIRONMENT==='development' && env.TIDCS_PRIVATE_AV_PREVIEW_ENABLED==='true' && !!env.TIDCS_PRIVATE_AV_BUCKET;
}
export class TidcsAvPreview {
  constructor(private readonly db:Database,private readonly env:Bindings){}
  private bucket():CandidateBucket {if(!tidcsAvEnabled(this.env))throw missing();return this.env.TIDCS_PRIVATE_AV_BUCKET!;}
  private scope(handle:string,actor:string,role:PlatformRole):Promise<Scope>{
    return this.db.transaction(async tx=>{await assertAuthor(tx,actor,role);const d=await ownDraft(tx,handle,actor,true);return {actor,revision:d.revision_id,digest:d.content_digest};});
  }
  private async again(handle:string,actor:string,role:PlatformRole,s:Scope){
    const c=await this.scope(handle,actor,role);if(c.revision!==s.revision||c.digest!==s.digest)throw missing();
  }
  async put(handle:string,actor:string,role:PlatformRole,request:Request){
    const bucket=this.bucket(),s=await this.scope(handle,actor,role),bytes=await boundedCandidate(request);await this.again(handle,actor,role,s);
    const b=await storeCandidate(bucket,s,bytes);await this.again(handle,actor,role,s);return candidateSummary(b);
  }
  async read(handle:string,actor:string,role:PlatformRole,part?:string,range?:string|null,expectedSha?:string){
    if(part!==undefined&&(!['video','captions','transcript'].includes(part)||!expectedSha||!(/^[a-f0-9]{64}$/).test(expectedSha)))throw missing();
    const bucket=this.bucket(),s=await this.scope(handle,actor,role),b=await checked(bucket,s);await this.again(handle,actor,role,s);if(!b||(part!==undefined&&b.sha256!==expectedSha))throw missing();
    return part===undefined?candidateSummary(b):candidateResponse(b,part,range??null);
  }
}
