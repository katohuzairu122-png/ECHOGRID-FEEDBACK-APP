/**
 * HFR-11-R03: Community Points are platform-issued (rules are written by platform roles, no business funds them), which is the withdrawn Network Points
 * model. NEW issuance and the execution of pending awards are therefore closed unless the Owner opens COMMUNITY_POINT_ISSUANCE_ENABLED (absent or anything
 * but the exact string "true" is closed). Existing accounts, balances, ledger history, reversals and negative reconciliation stay fully available, and
 * business-specific loyalty points and merchant-funded incentives are a different ledger and are not affected.
 */
export interface CommunityPointIssuanceEnv {
  COMMUNITY_POINT_ISSUANCE_ENABLED?: string | undefined;
}
export const isCommunityPointIssuanceEnabled = (env: CommunityPointIssuanceEnv | undefined): boolean =>
  env?.COMMUNITY_POINT_ISSUANCE_ENABLED === 'true';
