/** GOV-ENG-13: synthetic-only, no grant or policy ratification inferred from development. */
import type { Bindings } from '../config/env';
import {liveGovernanceEnabled} from './ops-runtime';
import type {GovernanceRuntimeEnv} from './ops-runtime';
import {mappedStaff} from './identity-conflicts';
import type {IdentityEnv} from './identity-conflicts';
export type AppealEnv=GovernanceRuntimeEnv & IdentityEnv & Pick<Bindings,'ENVIRONMENT'|'GOV_ENG_SUPPORT_SYNTHETIC_ENABLED'|'GOV_ENG_APPEALS_SYNTHETIC_ENABLED'|'GOV_ENG_INDEPENDENT_REVIEW_GRANTS'>;
export const appealsEnabled=(env:AppealEnv)=>(env.ENVIRONMENT==='development'&&env.GOV_ENG_SUPPORT_SYNTHETIC_ENABLED==='true'&&env.GOV_ENG_APPEALS_SYNTHETIC_ENABLED==='true')||liveGovernanceEnabled(env,'appeals');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function hasIndependentReviewGrant(env:AppealEnv,actorId:string,now=Math.floor(Date.now()/1000)):boolean{
  if(!appealsEnabled(env)||!uuid.test(actorId)||!mappedStaff(env,actorId,false,now))return false;
  try{
    const raw=env.GOV_ENG_INDEPENDENT_REVIEW_GRANTS;
    if(!raw||raw.length>32768)return false;
    const rows:unknown=JSON.parse(raw);
    if(!Array.isArray(rows)||rows.length>50)return false;
    const seen=new Set<string>();
    let granted=false;
    for(const value of rows){
      if(typeof value!=='object'||value===null||Array.isArray(value))return false;
      const r=value as Record<string,unknown>;
      if(typeof r.userId!=='string'||!uuid.test(r.userId)||seen.has(r.userId.toLowerCase())||r.permission!=='support:independent-review'||typeof r.expiresAt!=='number'||!Number.isSafeInteger(r.expiresAt)||typeof r.revoked!=='boolean')return false;
      seen.add(r.userId.toLowerCase());
      if(r.userId.toLowerCase()===actorId.toLowerCase()&&!r.revoked&&r.expiresAt>now)granted=true;
    }
    return granted;
  }catch{return false;}
}
export function independentlyEligible(input:{reviewerId:string;priorReviewers:(string|null)[];tenantConflict:boolean;reporterConflict:boolean}):boolean{
  return uuid.test(input.reviewerId)&&input.priorReviewers.length>0&&!input.tenantConflict&&!input.reporterConflict&&input.priorReviewers.every(id=>typeof id==='string'&&uuid.test(id)&&id.toLowerCase()!==input.reviewerId.toLowerCase());
}
