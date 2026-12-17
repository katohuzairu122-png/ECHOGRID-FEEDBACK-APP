/**
 * PCA-07 — candidate PC-ECON/2 is NOT a published policy.
 * Deliberately no credit quantity, financial conversion, cap, vesting period,
 * policy activation switch, or reference to the PC-ECON/1 issuance service.
 * An outcome preview is never trusted award evidence.
 */
export type CandidateAcquisitionOutcome =
  'excluded' | 'joined' | 'first_purchase_pending' |
  'first_purchase_confirmed' | 'repeat_purchase_confirmed';

export function assessAcquisitionCreditReadiness(outcome: CandidateAcquisitionOutcome) {
  const blockers = [
    'PC_ECON_2_NOT_APPROVED',
    'AUTHORITATIVE_ACQUISITION_EVIDENCE_NOT_IMPLEMENTED',
    'REFUND_REVERSAL_POLICY_NOT_APPROVED',
    'CROSS_PROGRAM_DUPLICATE_AWARD_POLICY_NOT_APPROVED',
    'AWARD_CAP_VEST_EXPIRY_RECOVERY_NOT_APPROVED',
  ];
  if (outcome !== 'first_purchase_confirmed' && outcome !== 'repeat_purchase_confirmed') {
    blockers.push('QUALIFYING_OUTCOME_NOT_ESTABLISHED');
  }
  // No award amount: a zero credit could be misinterpreted as a final decision.
  return { candidatePolicy: 'PC-ECON/2' as const, decision: 'blocked' as const, blockers };
}
