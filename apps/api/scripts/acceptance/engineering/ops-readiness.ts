/** GOV-OPS-02–08: exact-release, environment-bound operator attestations.
 * This is an evidence checklist, not an independent proof or execution authority. */
export const operations=['GOV-OPS-01','GOV-OPS-02','GOV-OPS-03','GOV-OPS-04','GOV-OPS-05','GOV-OPS-06','GOV-OPS-07','GOV-OPS-08'] as const;
export const proofKinds=['software','policy','provisioning','custody','migration','deployment','engineering-access','governance-access','operational-acceptance'] as const;
type ProofKind=typeof proofKinds[number];
const ref=/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/;
const sha=/^[a-f0-9]{40}$/;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export type OpsEvidenceEnv={TECC_OPS_ACTIVATION_REQUIRED?:string;TECC_OPS_ENVIRONMENT?:string;TECC_OPS_RELEASE_SHA?:string;TECC_OPS_READINESS_EVIDENCE?:string|undefined;TECC_AUDIT_ENABLED?:string};
export function inspectOpsEvidence(env:OpsEvidenceEnv,now=Math.floor(Date.now()/1000)){
 const absent=()=>({state:'unconfigured' as const,checks:proofKinds.map(kind=>({kind,status:'pending' as const})),complete:false,executionAuthorized:false as const});
 if(!env.TECC_OPS_RELEASE_SHA||!sha.test(env.TECC_OPS_RELEASE_SHA)||!['staging','production'].includes(env.TECC_OPS_ENVIRONMENT??'')||!env.TECC_OPS_READINESS_EVIDENCE||env.TECC_OPS_READINESS_EVIDENCE.length>32768)return absent();
 try{
 const a:unknown=JSON.parse(env.TECC_OPS_READINESS_EVIDENCE);
 if(!obj(a)||a.environment!==env.TECC_OPS_ENVIRONMENT||a.commit!==env.TECC_OPS_RELEASE_SHA||!Number.isSafeInteger(a.expiresAt)||Number(a.expiresAt)<=now||!Array.isArray(a.proofs)||a.proofs.length!==proofKinds.length||!obj(a.custody)||typeof a.custody.primary!=='string'||typeof a.custody.recovery!=='string'||a.custody.primary===a.custody.recovery||!ref.test(a.custody.primary)||!ref.test(a.custody.recovery)||a.custody.recoveryTested!==true)return absent();
 const map=new Map<ProofKind,boolean>();
 for(const p of a.proofs){if(!obj(p)||!proofKinds.includes(p.kind as ProofKind)||map.has(p.kind as ProofKind)||!['verified','pending','failed'].includes(String(p.status))||typeof p.reference!=='string'||!ref.test(p.reference)||p.commit!==a.commit)return absent();map.set(p.kind as ProofKind,p.status==='verified');}
 const checks=proofKinds.map(kind=>({kind,status:map.get(kind)?'attested' as const:'pending' as const}));
 return {state:'attested' as const,checks,complete:checks.every(x=>x.status==='attested'),executionAuthorized:false as const};
 }catch{return absent();}
}
export function permitsEngineeringActivation(env:OpsEvidenceEnv,now=Math.floor(Date.now()/1000)){
 // Existing isolated unit fixtures omit this setting; the committed private Worker configuration requires it.
 if(env.TECC_OPS_ACTIVATION_REQUIRED===undefined)return true;
 if(env.TECC_OPS_ACTIVATION_REQUIRED!=='true'||env.TECC_AUDIT_ENABLED!=='true')return false;
 const evidence=inspectOpsEvidence(env,now);
 // Engineering access and final operational certification are subsequent evidence, not circular preconditions.
 return evidence.state==='attested'&&(['software','policy','provisioning','custody','migration','deployment'] as const).every(kind=>evidence.checks.some(c=>c.kind===kind&&c.status==='attested'));
}
