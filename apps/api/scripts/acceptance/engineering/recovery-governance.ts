/** GOV-ENG-11: owner-controlled recovery observations, never a restore or provider credential. */
export type RecoveryEnv = { TECC_RECOVERY_REVIEW_ENABLED?: string; TECC_RECOVERY_OBSERVATIONS?: string; TECC_MIN_RECOVERY_WINDOW_SECONDS?: string };
type Observation = {environment:'production'|'staging'; observedAt:string; historyRetentionSeconds:number; snapshotCount:number; latestSnapshotAt:string|null; defaultBranchProtected:boolean};
const object=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const stamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(v)&&Number.isFinite(Date.parse(v));
function parse(value:unknown,now:number):Observation|null {
  if(!object(value)||(value.environment!=='production'&&value.environment!=='staging')||!stamp(value.observedAt)||Date.parse(value.observedAt)>now||!integer(value.historyRetentionSeconds)||!integer(value.snapshotCount)||typeof value.defaultBranchProtected!=='boolean')return null;
  if(value.snapshotCount===0?value.latestSnapshotAt!==null:!stamp(value.latestSnapshotAt)||Date.parse(value.latestSnapshotAt)>Date.parse(value.observedAt))return null;
  return {environment:value.environment,observedAt:value.observedAt,historyRetentionSeconds:value.historyRetentionSeconds,snapshotCount:value.snapshotCount,latestSnapshotAt:value.latestSnapshotAt as string|null,defaultBranchProtected:value.defaultBranchProtected};
}
export function inspectRecovery(env:RecoveryEnv,now=Date.now()) {
  const empty=(status:'not-configured'|'unavailable')=>({status,projects:[],restoreReadiness:'unverified' as const});
  if(env.TECC_RECOVERY_REVIEW_ENABLED!=='true')return empty('not-configured');
  try{
    const raw=env.TECC_RECOVERY_OBSERVATIONS;
    if(!raw||raw.length>8192)return empty('unavailable');
    const list:unknown=JSON.parse(raw);
    if(!Array.isArray(list)||list.length!==2)return empty('unavailable');
    const records=list.map(v=>parse(v,now));
    const production=records.find(v=>v?.environment==='production'),staging=records.find(v=>v?.environment==='staging');
    if(!production||!staging)return empty('unavailable');
    const rawMinimum=env.TECC_MIN_RECOVERY_WINDOW_SECONDS;
    const minimum=rawMinimum&&/^\d{1,9}$/.test(rawMinimum)&&Number(rawMinimum)>0?Number(rawMinimum):null;
    return {status:'observed' as const,projects:[production,staging].map(v=>({...v,freshness:now-Date.parse(v.observedAt)<=86400000?'recent':'stale',windowAssessment:minimum===null?'policy-not-configured':now-Date.parse(v.observedAt)>86400000?'stale':v.historyRetentionSeconds>=minimum?'meets-configured-minimum':'below-configured-minimum'})),restoreReadiness:'unverified' as const};
  }catch{return empty('unavailable');}
}
