import { describe, expect, it, vi } from 'vitest';
import { boundedCandidate, candidateResponse, candidateSummary, checked, parseCandidate, storeCandidate, TIDCS_AV_CAP, type CandidateBucket, type Scope } from './tidcs-av-wire';

const u32=(n:number)=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n);return b;};
const ascii=(s:string)=>new TextEncoder().encode(s);
function cat(...a:Uint8Array[]){const b=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let i=0;for(const x of a){b.set(x,i);i+=x.length;}return b;}
const box=(tag:string,...b:Uint8Array[])=>{const data=cat(...b);return cat(u32(data.length+8),ascii(tag),data);};
const full=(...b:Uint8Array[])=>cat(u32(0),...b);
function video(seconds=60,width=1920,height=1080){
  const sample=new Uint8Array(78),view=new DataView(sample.buffer);view.setUint16(24,width);view.setUint16(26,height);
  const track=(kind:string,desc:Uint8Array)=>box('trak',box('mdia',box('hdlr',full(u32(0),ascii(kind))),box('minf',box('stbl',box('stsd',full(u32(1),desc))))));
  // Structural fixture only, intentionally not claimed to be a decodable video.
  return cat(box('ftyp',ascii('isom0000')),box('moov',box('mvhd',full(u32(0),u32(0),u32(1000),u32(seconds*1000))),track('vide',box('avc1',sample)),track('soun',box('mp4a',new Uint8Array(28)))),box('mdat',ascii('fixture')));
}
async function bundle({seconds=60,width=1920,height=1080,caption='WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\nCandidate\n',transcript='Candidate\n',duration=seconds*1000,extra={}}: {seconds?:number;width?:number;height?:number;caption?:string;transcript?:string;duration?:number;extra?:Record<string,unknown>}={}){
  const parts={video:video(seconds,width,height),captions:ascii(caption),transcript:ascii(transcript)};
  const entries=Object.fromEntries(await Promise.all(Object.entries(parts).map(async ([k,b])=>[k,{bytes:b.length,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',Uint8Array.from(b).buffer)),x=>x.toString(16).padStart(2,'0')).join('')}])));
  const h=ascii(JSON.stringify({format:'tidcs-native-preview-v1',profile:'landscape',locale:'en',durationMs:duration,sourceReceiptSha256:'a'.repeat(64),parts:entries,...extra}));
  return cat(ascii('TIDCSAV1'),u32(h.length),h,...Object.values(parts));
}
const actor='11111111-1111-4111-8111-111111111111',scope:Scope={actor,revision:'33333333-3333-4333-8333-333333333333',digest:'b'.repeat(64)};
function memory(){
  const objects=new Map<string,{bytes:Uint8Array;stamp:Record<string,string>;type:string}>();
  const bucket:CandidateBucket={
    async put(k,b,o){expect(o.onlyIf).toEqual({etagDoesNotMatch:'*'});if(objects.has(k))return null;objects.set(k,{bytes:b.slice(),stamp:o.customMetadata,type:o.httpMetadata.contentType});return {};},
    async get(k){const o=objects.get(k);return o?{size:o.bytes.length,customMetadata:o.stamp,httpMetadata:{contentType:o.type},arrayBuffer:async()=>Uint8Array.from(o.bytes).buffer}:null;},
  };
  return {bucket,objects};
}
describe('P4E private native AV wire and custody',()=>{
  it('parses a closed typed bundle without claiming publication or source authority',async()=>{
    const b=await parseCandidate(await bundle());expect(candidateSummary(b)).toMatchObject({durationMs:60000,publicationBlocked:true,actualAVAttachment:false,sourceAuthorityVerified:false,providerAuthorized:false,releaseReady:false});
  });
  it('rejects bound digest mutation',async()=>{const b=await bundle();b[b.length-1]=0;await expect(parseCandidate(b)).rejects.toMatchObject({status:422});});
  it('rejects forged duration and mismatched profile geometry',async()=>{await expect(parseCandidate(await bundle({duration:59000}))).rejects.toMatchObject({status:422});await expect(parseCandidate(await bundle({width:1080}))).rejects.toMatchObject({status:422});});
  it('rejects media above 120 seconds',async()=>{await expect(parseCandidate(await bundle({seconds:121}))).rejects.toMatchObject({status:422});});
  it('rejects forged authority and malformed profile',async()=>{await expect(parseCandidate(await bundle({extra:{providerAuthorized:true}}))).rejects.toMatchObject({status:422});await expect(parseCandidate(await bundle({extra:{profile:['landscape']}}))).rejects.toMatchObject({status:422});});
  it('rejects embedded markup and invalid cue timing',async()=>{for(const caption of ['WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\n<b>x</b>','WEBVTT\n\n1\n00:00:01.000 --> 00:01:02.000\nx'])await expect(parseCandidate(await bundle({caption}))).rejects.toMatchObject({status:422});});
  it('requires correct binary content type, exact length and bounded stream',async()=>{
    await expect(boundedCandidate(new Request('http://local',{method:'POST',body:'x'}))).rejects.toMatchObject({status:415});
    const h={'Content-Type':'application/vnd.tidcs.av-preview','Content-Length':'2'};
    await expect(boundedCandidate(new Request('http://local',{method:'POST',headers:h,body:'x'}))).rejects.toMatchObject({status:422});
    await expect(boundedCandidate(new Request('http://local',{method:'POST',headers:{...h,'Content-Length':String(TIDCS_AV_CAP+1)},body:'x'}))).rejects.toMatchObject({status:413});
  });
  it('atomic create-only, exact duplicate, and changed content conflict',async()=>{
    const {bucket}=memory(),b=await bundle(),r=await storeCandidate(bucket,scope,b);
    expect((await storeCandidate(bucket,scope,b)).sha256).toBe(r.sha256);
    await expect(storeCandidate(bucket,scope,await bundle({transcript:'Different\n'}))).rejects.toMatchObject({status:409});
    expect((await checked(bucket,scope))?.sha256).toBe(r.sha256);
  });
  it('denies a foreign author, stale content revision and tampered storage',async()=>{
    const {bucket,objects}=memory();await storeCandidate(bucket,scope,await bundle());
    await expect(checked(bucket,{...scope,actor:'22222222-2222-4222-8222-222222222222'})).rejects.toMatchObject({status:404});
    await expect(checked(bucket,{...scope,digest:'c'.repeat(64)})).rejects.toMatchObject({status:404});
    const object=[...objects.values()][0]!;object.bytes[object.bytes.length-1]=0;
    await expect(checked(bucket,scope)).rejects.toMatchObject({status:404});
  });
  it('bounds range requests and protects transcript content',async()=>{
    const b=await parseCandidate(await bundle());
    const r=candidateResponse(b,'video','bytes=0-31');expect(r.status).toBe(206);expect((await r.arrayBuffer()).byteLength).toBe(32);
    expect(r.headers.get('cache-control')).toBe('private, no-store');
    expect(candidateResponse(b,'video','bytes=0-1,4-5').status).toBe(416);
    expect(candidateResponse(b,'captions','bytes=0-1').status).toBe(416);
    expect(candidateResponse(b,'transcript',null).headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(()=>candidateResponse(b,'publish',null)).toThrow();
  });
});

const state=vi.hoisted(()=>({authorized:true,actor:'11111111-1111-4111-8111-111111111111',digest:'b'.repeat(64),draft:true}));
vi.mock('./official-media-attachments',()=>({
  assertAuthor:async(_tx:unknown,a:string)=>{if(!state.authorized||a!==state.actor)throw Object.assign(new Error('denied'),{status:403});},
  ownDraft:async(_tx:unknown,_handle:string,a:string)=>{if(!state.draft||a!==state.actor)throw Object.assign(new Error('missing'),{status:404});return {revision_id:'33333333-3333-4333-8333-333333333333',content_digest:state.digest};},
}));
describe('P4E native service scope (database methods substituted only)',()=>{
  it('refuses every unbound, disabled, staging and production configuration',async()=>{
    const {tidcsAvEnabled}=await import('./tidcs-av-preview');const {bucket}=memory();
    for(const [environment,flag,binding] of [['development','false',bucket],['development','TRUE',bucket],['staging','true',bucket],['production','true',bucket],['development','true',undefined]])expect(tidcsAvEnabled({ENVIRONMENT:environment,TIDCS_PRIVATE_AV_PREVIEW_ENABLED:flag,TIDCS_PRIVATE_AV_BUCKET:binding} as never)).toBe(false);
    expect(tidcsAvEnabled({ENVIRONMENT:'development',TIDCS_PRIVATE_AV_PREVIEW_ENABLED:'true',TIDCS_PRIVATE_AV_BUCKET:bucket} as never)).toBe(true);
  });
  it('re-resolves current saved draft, denies wrong digest, revoked author and changed draft',async()=>{
    const {TidcsAvPreview}=await import('./tidcs-av-preview'),{bucket}=memory();
    const db={transaction:async(fn:(tx:unknown)=>Promise<unknown>)=>fn({})};
    const service=new TidcsAvPreview(db as never,{ENVIRONMENT:'development',TIDCS_PRIVATE_AV_PREVIEW_ENABLED:'true',TIDCS_PRIVATE_AV_BUCKET:bucket} as never);
    state.authorized=true;state.draft=true;state.digest=scope.digest;
    const bytes=await bundle(),handle='A'.repeat(22);
    const result=await service.put(handle,actor,'admin',new Request('http://local',{method:'POST',headers:{'Content-Type':'application/vnd.tidcs.av-preview'},body:Uint8Array.from(bytes)}));
    const valid=await service.read(handle,actor,'admin','video','bytes=0-9',result.sha256);
    expect(valid).toBeInstanceOf(Response);expect((valid as Response).status).toBe(206);
    await expect(service.read(handle,actor,'admin','video',null,'f'.repeat(64))).rejects.toMatchObject({status:404});
    await expect(service.read(handle,'22222222-2222-4222-8222-222222222222','admin')).rejects.toMatchObject({status:403});
    state.authorized=false;await expect(service.read(handle,actor,'admin')).rejects.toMatchObject({status:403});state.authorized=true;
    state.digest='c'.repeat(64);await expect(service.read(handle,actor,'admin')).rejects.toMatchObject({status:404});state.digest=scope.digest;
    state.draft=false;await expect(service.read(handle,actor,'admin')).rejects.toMatchObject({status:404});state.draft=true;
  });
});
