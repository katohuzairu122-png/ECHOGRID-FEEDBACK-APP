/** Offline GOV-ENG-FINAL-06 evidence evaluator. No network, deploy, migration or authorization. */
export const requiredEvidence=['exact-main-ci','migration-prefix','environment-protection','credential-isolation','backup-restore','rollback-plan','owner-policy','provider-provisioning','live-access','browser-acceptance'] as const;
export type EvidenceKind=typeof requiredEvidence[number];
export type Evidence={kind:EvidenceKind;commit:string;status:'verified'|'pending'|'failed';reference:string};
const sha=/^[a-f0-9]{40}$/;
export function inspectReleasePreparation(input:{candidate:string;main:string;journalCount:number;observedCount:number|null;expectedPendingCount:number;evidence:readonly Evidence[]}){
  const blockers:string[]=[];
  if(!sha.test(input.candidate)||!sha.test(input.main)||input.candidate!==input.main)blockers.push('exact-current-main-required');
  if(!Number.isSafeInteger(input.journalCount)||input.journalCount<1||input.observedCount===null||!Number.isSafeInteger(input.observedCount)||input.observedCount<0||input.observedCount>input.journalCount||!Number.isSafeInteger(input.expectedPendingCount)||input.expectedPendingCount<0||input.journalCount-input.observedCount!==input.expectedPendingCount)blockers.push('migration-count-reconciliation-required');
  for(const kind of requiredEvidence){
    const entries=input.evidence.filter(e=>e.kind===kind);
    if(entries.length!==1||entries[0]?.status!=='verified'||entries[0].commit!==input.candidate||!entries[0].reference.trim()||entries[0].reference.length>256)blockers.push(kind);
  }
  return {status:blockers.length?'blocked' as const:'evidence-complete' as const,blockers,executionAuthorized:false as const,activationAuthorized:false as const};
}
