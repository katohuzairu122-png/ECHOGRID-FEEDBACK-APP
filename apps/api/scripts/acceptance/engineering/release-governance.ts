/** GOV-ENG-09: fixed repository, fixed read endpoints, no dispatch, deployment or rollback action. */
export type ReleaseEnv = { TECC_RELEASE_REVIEW_ENABLED?: string; TECC_GITHUB_READ_TOKEN?: string };
type Fetcher = (url: string, init: RequestInit)=>Promise<Response>;
const root='https://api.github.com/repos/katohuzairu122-png/ECHOGRID-FEEDBACK-APP';
const object=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const statuses=['queued','in_progress','completed','requested','waiting','pending'];
const conclusions=['success','failure','cancelled','skipped','timed_out','action_required','neutral','stale','startup_failure'];
type Run={id:number;commit:string;status:string;conclusion:string|null};
type Observation={status:'observed'|'not-observed'|'unavailable';run:Run|null};
const empty=(status:Observation['status']):Observation=>({status,run:null});
const maxBytes=256*1024;
async function read(path:string, token:string, fetcher:Fetcher):Promise<unknown>{
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),4000);
  try {
    const response=await fetcher(root+path,{method:'GET',redirect:'error',headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'Tentaship-Engineering'},signal:controller.signal});
    if(!response.ok||!response.body)return null;
    const reader=response.body.getReader();
    let size=0;const chunks:Uint8Array[]=[];
    try {
      for(;;){const item=await reader.read();if(item.done)break;size+=item.value.byteLength;if(size>maxBytes)return null;chunks.push(item.value);}
    }finally{await reader.cancel().catch(()=>undefined);}
    const bytes=new Uint8Array(size);let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    return JSON.parse(new TextDecoder().decode(bytes));
  }catch{return null;}finally{clearTimeout(timer);}
}
function runEvidence(body:unknown,event:string,expectedSha?:string):Observation{
  if(!object(body)||!Array.isArray(body.workflow_runs)||body.workflow_runs.length>10)return empty('unavailable');
  const first=body.workflow_runs[0];
  if(first===undefined)return empty('not-observed');
  // Do not choose an older green run when the latest run is failed or pending.
  if(!object(first)||first.event!==event||first.head_branch!=='main'||!sha(first.head_sha)||(expectedSha!==undefined&&first.head_sha!==expectedSha)||typeof first.id!=='number'||!Number.isSafeInteger(first.id)||first.id<=0||typeof first.status!=='string'||!statuses.includes(first.status)||!(first.conclusion===null||(typeof first.conclusion==='string'&&conclusions.includes(first.conclusion)))||(first.status==='completed'&&first.conclusion===null)||(first.status!=='completed'&&first.conclusion!==null))return empty('unavailable');
  return {status:'observed',run:{id:first.id,commit:first.head_sha,status:first.status,conclusion:first.conclusion as string|null}};
}
export function evaluateProtection(body:unknown){
  const unknown={status:'unavailable' as const,reviewersConfigured:false,preventSelfReview:false,customBranchPolicy:false};
  if(!object(body)||body.name!=='production'||!Array.isArray(body.protection_rules))return unknown;
  const reviewer=body.protection_rules.find((rule:unknown)=>object(rule)&&rule.type==='required_reviewers');
  const reviewersConfigured=object(reviewer)&&Array.isArray(reviewer.reviewers)&&reviewer.reviewers.length>0;
  const preventSelfReview=object(reviewer)&&reviewer.prevent_self_review===true;
  const branch=body.deployment_branch_policy;
  return {status:'observed' as const,reviewersConfigured,preventSelfReview,customBranchPolicy:object(branch)&&branch.custom_branch_policies===true};
}
export async function inspectRelease(env:ReleaseEnv,fetcher:Fetcher=fetch){
  const token=env.TECC_GITHUB_READ_TOKEN;
  const initial={mainSha:null as string|null,ci:empty('unavailable'),deployment:empty('unavailable'),migration:empty('unavailable'),protection:evaluateProtection(null)};
  if(env.TECC_RELEASE_REVIEW_ENABLED!=='true'||!token||token.length>4096)return {...initial,status:'not-configured' as const};
  const main=await read('/branches/main',token,fetcher);
  if(!object(main)||main.name!=='main'||!object(main.commit)||!sha(main.commit.sha))return {...initial,status:'unavailable' as const};
  const current=main.commit.sha;
  const [ci,deployment,migration,protection]=await Promise.all([
    read('/actions/workflows/ci-cd.yml/runs?branch=main&event=push&head_sha='+current+'&per_page=10',token,fetcher),
    read('/actions/workflows/deploy-production.yml/runs?branch=main&event=workflow_dispatch&per_page=10',token,fetcher),
    read('/actions/workflows/migrate-production.yml/runs?branch=main&event=workflow_dispatch&per_page=10',token,fetcher),
    read('/environments/production',token,fetcher),
  ]);
  return {status:'observed' as const,mainSha:current,ci:runEvidence(ci,'push',current),deployment:runEvidence(deployment,'workflow_dispatch'),migration:runEvidence(migration,'workflow_dispatch'),protection:evaluateProtection(protection)};
}
