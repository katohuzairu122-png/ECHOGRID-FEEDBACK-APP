import { apiFetchResponse } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { canUsePlatform, moderationPath } from '../../../../moderation';

// redirect:'manual', never 'error': the Workers runtime throws a TypeError for redirect:'error'. A 3xx is not ok, so it is refused below and never followed.
const CAP=12*1024*1024;
const PRIVATE={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Referrer-Policy':'no-referrer'};
const refused=(status=404)=>new Response(null,{status,headers:PRIVATE});
type Params={params:Promise<{handle:string;part?:string[]}>};
const valid=(handle:string)=>/^[A-Za-z0-9_-]{22}$/.test(handle);
const base=(handle:string)=>`${moderationPath}/posts/${handle}/tidcs-av`;
async function allowed(request:Request,handle:string){
  return valid(handle)&&!new URL(request.url).search&&request.headers.get('sec-fetch-site')!=='cross-site'&&canUsePlatform(await getCurrentUser());
}
export async function POST(request:Request,{params}:Params){
  const {handle,part}=await params;
  if(part?.length||!await allowed(request,handle)||request.headers.get('origin')!==new URL(request.url).origin)return refused();
  if(request.headers.get('content-type')!=='application/vnd.tidcs.av-preview')return refused(415);
  const declared=request.headers.get('content-length');
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>CAP))return refused(413);
  if(!request.body)return refused(422);
  const chunks:Uint8Array[]=[];let total=0;const reader=request.body.getReader();
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>CAP){await reader.cancel().catch(()=>{});return refused(413);}chunks.push(value);}
    if(!total||(declared!==null&&Number(declared)!==total))return refused(422);
    const bytes=new Uint8Array(total);let i=0;for(const b of chunks){bytes.set(b,i);i+=b.length;}
    const r=await apiFetchResponse(base(handle),{method:'POST',body:bytes,headers:{'Content-Type':'application/vnd.tidcs.av-preview'},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(30000)});
    if(!r.ok)return refused([401,403,404,409,413,415,422].includes(r.status)?r.status:503);
    return new Response(r.body,{status:201,headers:{...PRIVATE,'Content-Type':'application/json'}});
  }catch{return refused(503);}finally{reader.releaseLock();}
}
export async function GET(request:Request,{params}:Params){
  const {handle,part=[]}=await params;
  if(!await allowed(request,handle)||part.length!==0&&(part.length!==2||!(/^[a-f0-9]{64}$/).test(part[0]!)||!['video','captions','transcript'].includes(part[1]!)))return refused();
  const range=request.headers.get('range');
  if(range&&(part[1]!=='video'||!/^bytes=\d{1,9}-\d{0,9}$/.test(range)))return refused(416);
  try{
    const r=await apiFetchResponse(base(handle)+(part.length?'/'+part.join('/'):''),{headers:range?{Range:range}:{},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(30000)});
    if(r.status===416){const contentRange=r.headers.get('content-range');if(!contentRange||!/^bytes \*\/\d{1,9}$/.test(contentRange))return refused(416);return new Response(null,{status:416,headers:{...PRIVATE,'Content-Range':contentRange}});}
    if(!r.ok)return refused(r.status===503?503:404);
    const type=r.headers.get('content-type')??'';
    if(!part.length){if(!type.startsWith('application/json')||r.status!==200)return refused();return new Response(r.body,{headers:{...PRIVATE,'Content-Type':'application/json'}});}
    const expected=part[1]==='video'?'video/mp4':part[1]==='captions'?'text/vtt; charset=utf-8':'text/plain; charset=utf-8';
    const length=r.headers.get('content-length');
    if(type!==expected||length===null||!/^\d+$/.test(length)||Number(length)<1||Number(length)>CAP||![200,206].includes(r.status))return refused();
    const headers=new Headers({...PRIVATE,'Content-Type':expected,'Content-Length':length});
    if(part[1]==='video')headers.set('Accept-Ranges','bytes');
    if(r.status===206){const cr=r.headers.get('content-range');if(!range||!cr||!/^bytes \d+-\d+\/\d+$/.test(cr))return refused();headers.set('Content-Range',cr);}
    return new Response(r.body,{status:r.status,headers});
  }catch{return refused(503);}
}
