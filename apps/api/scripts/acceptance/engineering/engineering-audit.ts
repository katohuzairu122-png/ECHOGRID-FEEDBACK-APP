/** GOV-ENG-12: isolated D1 append-only engineering access evidence. No application DB credentials. */
export type AuditEnv={TECC_AUDIT_ENABLED?:string; TECC_AUDIT_DB?:D1Database; TECC_AUDIT_HMAC_KEY?:string};
const paths=['/','/architecture','/development','/infrastructure','/database','/diagnostics','/incidents','/releases','/security','/integrations','/recovery','/audit'];
export type AuditDecision='allowed'|'scope-denied'|'method-denied'|'unknown-route';
export const AUDIT_INSERT='INSERT INTO tecc_access_events (id, occurred_at, actor_digest, route, decision) VALUES (?, ?, ?, ?, ?)';
export const AUDIT_RECENT='SELECT decision, count(*) AS total FROM tecc_access_events WHERE occurred_at >= ? GROUP BY decision';
export async function recordAccess(env:AuditEnv,subject:string,path:string,decision:AuditDecision,now=Date.now()):Promise<'disabled'|'recorded'|'unavailable'> {
  if(env.TECC_AUDIT_ENABLED===undefined||env.TECC_AUDIT_ENABLED==='false')return 'disabled';
  if(env.TECC_AUDIT_ENABLED!=='true'||!env.TECC_AUDIT_DB||!env.TECC_AUDIT_HMAC_KEY||env.TECC_AUDIT_HMAC_KEY.length<32||env.TECC_AUDIT_HMAC_KEY.length>512||!/^[a-zA-Z0-9_-]{1,128}$/.test(subject))return 'unavailable';
  try{
    const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.TECC_AUDIT_HMAC_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('tecc:v1:'+subject)));
    const digest=Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
    const r=await env.TECC_AUDIT_DB.prepare(AUDIT_INSERT).bind(crypto.randomUUID(),now,digest,paths.includes(path)?path:'other',decision).run();
    return r.success?'recorded':'unavailable';
  }catch{return 'unavailable';}
}
export async function inspectAudit(env:AuditEnv,now=Date.now()){
  const empty=(status:'not-configured'|'unavailable')=>({status,counts:null});
  if(env.TECC_AUDIT_ENABLED!=='true'||!env.TECC_AUDIT_DB)return empty('not-configured');
  try{
    const result=await env.TECC_AUDIT_DB.prepare(AUDIT_RECENT).bind(now-86400000).all<{decision:string;total:number}>();
    const counts:Record<AuditDecision,number>={allowed:0,'scope-denied':0,'method-denied':0,'unknown-route':0};
    if(!result.success||result.results.length>4)return empty('unavailable');
    const seen=new Set<string>();
    for(const row of result.results){
      if(!Object.prototype.hasOwnProperty.call(counts,row.decision)||seen.has(row.decision)||!Number.isSafeInteger(row.total)||row.total<0)return empty('unavailable');
      seen.add(row.decision);counts[row.decision as AuditDecision]=row.total;
    }
    return {status:'observed' as const,counts};
  }catch{return empty('unavailable');}
}
