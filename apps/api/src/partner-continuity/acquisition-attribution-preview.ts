/**
 * PCA-06 candidate measurement contract. Internal only: the future adapter must
 * re-resolve exit, cohort, accepted offer, consented first join and purchase
 * facts from authoritative storage. No client-supplied evidence, persistence,
 * ledger changes or API projection are authorized by this module.
 */
export type AcquisitionEvidence = {
  exitId: string;
  originBusinessId: string;
  destinationBusinessId: string;
  customerId: string;
  membershipId: string;
  offerVersionId: string;
  selectionId: string;
  joinEventId: string;
  selectedAt: number;
  joinedAt: number;
  exitConfirmed: boolean;
  exitReversed: boolean;
  affectedCustomer: boolean;
  selectionAuthorized: boolean;
  joinConsentValid: boolean;
  firstRelationship: boolean;
  isTest: boolean;
  erased: boolean;
  fraudHold: boolean;
};
export type PurchaseEvidence = {
  id: string;
  businessId: string;
  customerId: string;
  membershipId: string;
  occurredAt: number;
  paymentStatus: 'confirmed' | 'refunded' | 'reversed';
  // Must be resolved by a future authoritative purchase/reversal adapter.
  // An original purchase amount by itself does NOT prove positive net value.
  positiveNetVerified: boolean;
  isTest: boolean;
};
export type MeasurementWindow = {
  asOf: number;
  refundReviewMs: number;
};
type Outcome = 'excluded' | 'joined' | 'first_purchase_pending' | 'first_purchase_confirmed' | 'repeat_purchase_confirmed';

function validWindow(w: MeasurementWindow): boolean {
  return Number.isSafeInteger(w.asOf) && w.asOf >= 0 &&
    Number.isSafeInteger(w.refundReviewMs) && w.refundReviewMs > 0;
}
function validEvidence(e: AcquisitionEvidence, w: MeasurementWindow): boolean {
  return validWindow(w) && [
    e.exitId,e.originBusinessId,e.destinationBusinessId,e.customerId,e.membershipId,
    e.offerVersionId,e.selectionId,e.joinEventId,
  ].every(v=>typeof v==='string' && v.trim().length>0) &&
    e.originBusinessId!==e.destinationBusinessId &&
    e.exitConfirmed===true && e.exitReversed===false && e.affectedCustomer===true &&
    e.selectionAuthorized===true && e.joinConsentValid===true && e.firstRelationship===true &&
    e.isTest===false && e.erased===false && e.fraudHold===false &&
    Number.isSafeInteger(e.selectedAt) && Number.isSafeInteger(e.joinedAt) &&
    e.selectedAt>=0 && e.selectedAt<=e.joinedAt && e.joinedAt<=w.asOf;
}

/** Exact duplicate purchase snapshots collapse; conflicting snapshots of the
 * same event are excluded, not chosen according to input order. A later
 * authoritative read can recompute the result after refund/reversal. */
export function previewAcquisitionOutcome(e: AcquisitionEvidence, purchases: readonly PurchaseEvidence[], w: MeasurementWindow): Outcome {
  if (!validEvidence(e,w)) return 'excluded';
  const unique = new Map<string, PurchaseEvidence>();
  const conflicts = new Set<string>();
  for (const p of purchases) {
    if (!p.id) continue;
    const prev=unique.get(p.id);
    if (prev && (
      prev.businessId!==p.businessId || prev.customerId!==p.customerId || prev.membershipId!==p.membershipId ||
      prev.occurredAt!==p.occurredAt || prev.paymentStatus!==p.paymentStatus ||
      prev.positiveNetVerified!==p.positiveNetVerified || prev.isTest!==p.isTest
    )) conflicts.add(p.id);
    else unique.set(p.id,p);
  }
  const eligible=[...unique.values()].filter(p=>!conflicts.has(p.id) &&
    p.businessId===e.destinationBusinessId && p.customerId===e.customerId &&
    p.membershipId===e.membershipId && p.paymentStatus==='confirmed' &&
    p.positiveNetVerified===true && p.isTest===false &&
    Number.isSafeInteger(p.occurredAt) && p.occurredAt>=e.joinedAt && p.occurredAt<=w.asOf);
  const mature=eligible.filter(p=>w.asOf-p.occurredAt>=w.refundReviewMs).length;
  if (mature>=2) return 'repeat_purchase_confirmed';
  if (mature===1) return 'first_purchase_confirmed';
  return eligible.length ? 'first_purchase_pending' : 'joined';
}

/** Candidate aggregate only; no raw customer IDs in the returned projection.
 * Repeated/conflicting claims for the same destination relationship are excluded
 * from the funnel unless they identify exactly the same attribution. Counts are
 * not an approved commercial or financial dashboard. No totals across tenants. */
export function previewAcquisitionFunnel(destinationBusinessId: string, evidence: readonly AcquisitionEvidence[],
    purchases: readonly PurchaseEvidence[], w: MeasurementWindow) {
  if (!destinationBusinessId || !validWindow(w)) return null;
  const rows = new Map<string, AcquisitionEvidence>();
  const conflicts = new Set<string>();
  for (const e of evidence) {
    if (e.destinationBusinessId!==destinationBusinessId || !e.customerId) continue;
    const key=e.customerId;
    const previous=rows.get(key);
    if (previous && (previous.exitId!==e.exitId || previous.membershipId!==e.membershipId ||
        previous.originBusinessId!==e.originBusinessId || previous.offerVersionId!==e.offerVersionId ||
        previous.selectionId!==e.selectionId || previous.joinEventId!==e.joinEventId ||
        previous.selectedAt!==e.selectedAt || previous.joinedAt!==e.joinedAt ||
        validEvidence(previous,w)!==validEvidence(e,w))) conflicts.add(key);
    else rows.set(key,e);
  }
  const counts={joined:0,firstPurchasePending:0,firstPurchaseConfirmed:0,repeatPurchaseConfirmed:0};
  for (const [key,e] of rows) {
    if(conflicts.has(key)) continue;
    const state=previewAcquisitionOutcome(e,purchases,w);
    if(state==='excluded') continue;
    counts.joined++;
    if(state==='first_purchase_pending') counts.firstPurchasePending++;
    if(state==='first_purchase_confirmed'||state==='repeat_purchase_confirmed') counts.firstPurchaseConfirmed++;
    if(state==='repeat_purchase_confirmed') counts.repeatPurchaseConfirmed++;
  }
  return { ...counts, conversionRate: counts.joined===0 ? null : counts.firstPurchaseConfirmed/counts.joined,
    repeatRate: counts.firstPurchaseConfirmed===0 ? null : counts.repeatPurchaseConfirmed/counts.firstPurchaseConfirmed };
}
