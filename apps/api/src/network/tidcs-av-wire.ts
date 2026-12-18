/** P4E: isolated native MEDIA draft preview; no publishable attachment or provider authority. */
import { AppError } from '../lib/errors';
async function sha256Hex(bytes:Uint8Array):Promise<string>{return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',Uint8Array.from(bytes).buffer)),b=>b.toString(16).padStart(2,'0')).join('');}

export const TIDCS_AV_CAP = 12 * 1024 * 1024;
const TEXT_CAP = 256 * 1024;
const SHA = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const missing = () => new AppError('Private candidate unavailable.', 404, 'NOT_FOUND');
const invalid = () => new AppError('Invalid private audiovisual bundle.', 422, 'TIDCS_AV_INVALID');
const conflict = () => new AppError('This draft revision already holds different candidate bytes.', 409, 'TIDCS_AV_CONFLICT');
const unavailable = () => new AppError('Private candidate storage unavailable.', 503, 'TIDCS_AV_STORAGE');
function ensure(v: unknown): asserts v { if (!v) throw invalid(); }
type Part = 'video' | 'captions' | 'transcript';
const PARTS = ['video','captions','transcript'] as const;
const types = {video:'video/mp4',captions:'text/vtt; charset=utf-8',transcript:'text/plain; charset=utf-8'};
type Entry = {bytes:number;sha256:string};
type Profile = 'landscape'|'portrait'|'square';
type Header = {format:'tidcs-native-preview-v1';profile:Profile;locale:string;durationMs:number;sourceReceiptSha256:string;parts:Record<Part,Entry>};
type Bundle = {header:Header;parts:Record<Part,Uint8Array>;sha256:string};
export type Scope = {actor:string;revision:string;digest:string};
type CandidateObject = {size:number;httpMetadata?: {contentType?:string};customMetadata?:Record<string,string>;arrayBuffer():Promise<ArrayBuffer>};
/** Conditional writes are mandatory. A genuine private R2 binding supplies this contract. */
export interface CandidateBucket {
  put(key:string,bytes:Uint8Array,options:{onlyIf:{etagDoesNotMatch:'*'};httpMetadata:{contentType:string};customMetadata:Record<string,string>}):Promise<unknown|null>;
  get(key:string):Promise<CandidateObject|null>;
}
const wireType='application/vnd.tidcs.av-preview';
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:false});
function exact(value:unknown,keys:readonly string[]):value is Record<string,unknown> {
  return !!value && typeof value==='object' && !Array.isArray(value) && Object.keys(value).length===keys.length && keys.every(k=>Object.hasOwn(value,k));
}
/** Only a bounded structural check; not a trusted decode/moderation or proof of origin. */
function mp4Duration(bytes:Uint8Array,profile:Profile):number {
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let count=0;
  type B={type:string;start:number;end:number};
  const tag=(i:number)=>String.fromCharCode(...bytes.subarray(i,i+4));
  const boxes=(start:number,end:number):B[]=>{
    const out:B[]=[];
    while(start<end){ensure(++count<=4096 && end-start>=8);
      let len=v.getUint32(start),head=8;
      if(len===1){ensure(end-start>=16);const n=v.getBigUint64(start+8);ensure(n<=BigInt(end-start));len=Number(n);head=16;}
      ensure(len>=head && len<=end-start);out.push({type:tag(start+4),start:start+head,end:start+len});start+=len;}
    ensure(start===end);return out;
  };
  const one=(a:B[],t:string):B=>{const q=a.filter(b=>b.type===t);ensure(q.length===1);return q[0]!;};
  const sub=(b:B)=>boxes(b.start,b.end);
  const root=boxes(0,bytes.length);
  ensure(root[0]?.type==='ftyp' && root[0].end-root[0].start>=8 && root.some(b=>b.type==='mdat'&&b.end>b.start) && !root.some(b=>['moof','mfra','sidx'].includes(b.type)));
  const moov=sub(one(root,'moov'));ensure(!moov.some(b=>b.type==='mvex'));
  const mv=one(moov,'mvhd'),version=bytes[mv.start];ensure((version===0||version===1) && mv.end-mv.start>=(version===1?32:20));
  const scale=v.getUint32(mv.start+(version===1?20:12)),ticks=version===1?v.getBigUint64(mv.start+24):BigInt(v.getUint32(mv.start+16));
  ensure(scale>0 && ticks>0n && ticks<=BigInt(scale)*120n && ticks*1000n%BigInt(scale)===0n);
  const tracks=moov.filter(b=>b.type==='trak');ensure(tracks.length===2);
  const kinds=tracks.map(t=>{const md=sub(one(sub(t),'mdia'));const hd=one(md,'hdlr');ensure(hd.end-hd.start>=12);
    const kind=tag(hd.start+8),table=sub(one(sub(one(md,'minf')),'stbl')),desc=one(table,'stsd');
    ensure(desc.end-desc.start>=16 && v.getUint32(desc.start+4)===1);
    const sample=boxes(desc.start+8,desc.end);ensure(sample.length===1 && (kind==='vide'?sample[0]!.type==='avc1':kind==='soun'&&sample[0]!.type==='mp4a'));
    if(kind==='vide'){const e=sample[0]!;ensure(e.end-e.start>=78);const expected=profile==='portrait'?[1080,1920]:profile==='square'?[1080,1080]:[1920,1080];ensure(v.getUint16(e.start+24)===expected[0]&&v.getUint16(e.start+26)===expected[1]);}return kind;});
  ensure(kinds.includes('vide') && kinds.includes('soun'));
  return Number(ticks*1000n/BigInt(scale));
}
function validateText(bytes:Uint8Array,part:'captions'|'transcript',duration:number) {
  const value=decoder.decode(bytes);ensure(value.length>0 && !Array.from(value).some(c=>{const n=c.charCodeAt(0);return n<32&&n!==9&&n!==10&&n!==13;}));
  if(part==='transcript'){ensure(!/[<>]/.test(value));return;}
  const text=value.replace(/\r\n/g,'\n').trimEnd();ensure(text.startsWith('WEBVTT\n\n'));
  const cues=text.slice(8).split('\n\n');ensure(cues.length>0&&cues.length<=256);
  const time=(s:string)=>{const m=/^(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/.exec(s);ensure(m && Number(m[2])<60&&Number(m[3])<60);return Number(m[1])*3600000+Number(m[2])*60000+Number(m[3])*1000+Number(m[4]);};
  let previous=0;
  for(const [i,cue] of cues.entries()){const lines=cue.split('\n');const number=lines.shift();ensure(number===String(i+1));const timeline=lines.shift()!;const m=/^(\d{2}:\d{2}:\d{2}\.\d{3}) --> (\d{2}:\d{2}:\d{2}\.\d{3})$/.exec(timeline);ensure(m && lines.length>0&&lines.every(l=>l.trim().length>0&&!/[<>]/.test(l)));
    const start=time(m[1]!),end=time(m[2]!);ensure(start>=previous&&end>start&&end<=duration);previous=end;}
}
export async function parseCandidate(bytes:Uint8Array):Promise<Bundle> {
  try{
    ensure(bytes.length>=16&&bytes.length<=TIDCS_AV_CAP&&decoder.decode(bytes.subarray(0,8))==='TIDCSAV1');
    const n=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(8);
    ensure(n>0&&n<=4096&&12+n<bytes.length);
    const encoded=decoder.decode(bytes.subarray(12,12+n)),raw:unknown=JSON.parse(encoded);
    ensure(exact(raw,['format','profile','locale','durationMs','sourceReceiptSha256','parts']));
    ensure(raw.format==='tidcs-native-preview-v1'&&typeof raw.profile==='string'&&['landscape','portrait','square'].includes(raw.profile)&&typeof raw.locale==='string'&&/^[a-z]{2}(?:-[A-Z]{2})?$/.test(raw.locale)&&Number.isSafeInteger(raw.durationMs)&&Number(raw.durationMs)>=1000&&Number(raw.durationMs)<=120000&&typeof raw.sourceReceiptSha256==='string'&&SHA.test(raw.sourceReceiptSha256)&&exact(raw.parts,PARTS));
    // Canonical serialization eliminates duplicate keys and ambiguous numeric/field encodings.
    const entries={} as Record<Part,Entry>,parts={} as Record<Part,Uint8Array>;let offset=12+n;
    for(const p of PARTS){const e=raw.parts[p];ensure(exact(e,['bytes','sha256'])&&Number.isSafeInteger(e.bytes)&&Number(e.bytes)>0&&Number(e.bytes)<=(p==='video'?TIDCS_AV_CAP:TEXT_CAP)&&typeof e.sha256==='string'&&SHA.test(e.sha256));
      entries[p]={bytes:Number(e.bytes),sha256:e.sha256};const end=offset+entries[p].bytes;ensure(end<=bytes.length);parts[p]=bytes.subarray(offset,end);ensure(await sha256Hex(parts[p])===entries[p].sha256);offset=end;}
    const header:Header={format:'tidcs-native-preview-v1',profile:raw.profile as Profile,locale:raw.locale,durationMs:Number(raw.durationMs),sourceReceiptSha256:raw.sourceReceiptSha256,parts:entries};
    ensure(offset===bytes.length&&JSON.stringify(header)===encoded&&mp4Duration(parts.video,header.profile)===header.durationMs);
    validateText(parts.captions,'captions',header.durationMs);validateText(parts.transcript,'transcript',header.durationMs);
    return {header,parts,sha256:await sha256Hex(bytes)};
  }catch{throw invalid();}
}
export async function boundedCandidate(request:Request):Promise<Uint8Array>{
  if(request.headers.get('content-type')!==wireType)throw new AppError('Unsupported candidate format.',415,'TIDCS_AV_TYPE');
  const length=request.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>TIDCS_AV_CAP))throw new AppError('Candidate exceeds limit.',413,'TIDCS_AV_LIMIT');
  if(!request.body)throw invalid();
  const reader=request.body.getReader(),chunks:Uint8Array[]=[];let count=0;
  try {for(;;){const {done,value}=await reader.read();if(done)break;count+=value.length;if(count>TIDCS_AV_CAP){await reader.cancel().catch(()=>{});throw new AppError('Candidate exceeds limit.',413,'TIDCS_AV_LIMIT');}chunks.push(value);}}
  finally{reader.releaseLock();}
  if(!count||(length!==null&&Number(length)!==count))throw invalid();
  const result=new Uint8Array(count);let i=0;for(const c of chunks){result.set(c,i);i+=c.length;}return result;
}
const key=(s:Scope)=>{if(!UUID.test(s.actor)||!UUID.test(s.revision)||!SHA.test(s.digest))throw missing();return 'official/tidcs-preview/v1/'+s.revision;};
const stamp=(s:Scope,b:Bundle)=>({actor:s.actor,revision:s.revision,contentDigest:s.digest,sha256:b.sha256});
export async function checked(bucket:CandidateBucket,s:Scope):Promise<Bundle|null>{
  try{
    const o=await bucket.get(key(s));if(!o)return null;
    if(!Number.isSafeInteger(o.size)||o.size<16||o.size>TIDCS_AV_CAP||o.httpMetadata?.contentType!==wireType||
      o.customMetadata?.actor!==s.actor||o.customMetadata?.revision!==s.revision||o.customMetadata?.contentDigest!==s.digest||!SHA.test(o.customMetadata?.sha256??''))throw missing();
    const bytes=new Uint8Array(await o.arrayBuffer());if(bytes.length!==o.size)throw missing();
    const b=await parseCandidate(bytes);if(b.sha256!==o.customMetadata.sha256)throw missing();return b;
  }catch{throw missing();}
}
export async function storeCandidate(bucket:CandidateBucket,s:Scope,bytes:Uint8Array):Promise<Bundle>{
  const b=await parseCandidate(bytes);
  try {
    // Atomic create-only; retries never overwrite a previous candidate.
    await bucket.put(key(s),bytes,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:wireType},customMetadata:stamp(s,b)});
  }catch{throw unavailable();}
  const stored=await checked(bucket,s);if(!stored||stored.sha256!==b.sha256)throw conflict();return stored;
}
export const candidateSummary=(b:Bundle)=>({format:b.header.format,profile:b.header.profile,locale:b.header.locale,durationMs:b.header.durationMs,sha256:b.sha256,parts:b.header.parts,sourceReceiptSha256:b.header.sourceReceiptSha256,publicationBlocked:true,actualAVAttachment:false,releaseReady:false,providerAuthorized:false,sourceAuthorityVerified:false});
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Referrer-Policy':'no-referrer'};
export function candidateResponse(b:Bundle,part:string,range:string|null):Response{
  if(!PARTS.includes(part as Part))throw missing();
  const p=part as Part,bytes=b.parts[p],h=new Headers({...headers,'Content-Type':types[p],'Content-Length':String(bytes.length)});
  if(p==='video')h.set('Accept-Ranges','bytes');
  if(!range)return new Response(Uint8Array.from(bytes).buffer,{headers:h});
  const m=p==='video'&&/^bytes=(\d{1,9})-(\d{0,9})$/.exec(range);
  const start=m?Number(m[1]):-1,end=m?Math.min(m[2]?Number(m[2]):bytes.length-1,bytes.length-1):-1;
  if(!m||start<0||start>=bytes.length||end<start)return new Response(null,{status:416,headers:{...headers,'Content-Range':`bytes */${bytes.length}`}});
  h.set('Content-Range',`bytes ${start}-${end}/${bytes.length}`);h.set('Content-Length',String(end-start+1));
  return new Response(Uint8Array.from(bytes.subarray(start,end+1)).buffer,{status:206,headers:h});
}
