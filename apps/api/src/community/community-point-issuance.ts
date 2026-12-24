/**
 * HFR-11-R03: Community Points are platform-issued (rules are written by platform roles, no business funds them), which is the withdrawn Network Points
 * model. NEW issuance and the execution of pending awards are therefore closed unless the Owner opens COMMUNITY_POINT_ISSUANCE_ENABLED (absent or anything
 * but the exact string "true" is closed). Existing accounts, balances, ledger history, reversals and negative reconciliation stay fully available, and
 * business-specific loyalty points and merchant-funded incentives are a different ledger and are not affected.
 */
export interface CommunityPointIssuanceEnv {
  COMMUNITY_POINT_ISSUANCE_ENABLED?: string | undefined;
  ENVIRONMENT?: string | undefined;
}
/**
 * HFR-12G (Owner: "permanently close new Network Points issuance"): in any DEPLOYED environment (staging or production, and any value other than an unset or
 * `development` environment) issuance is closed whatever the control says, so setting it by mistake or by a changed configuration cannot reopen it. The
 * control is honoured only where ENVIRONMENT is unset (unit and disposable-database tests of the mechanism) or `development`. Reopening a deployed
 * environment is therefore a code change that needs the Owner's explicit decision, not a configuration change.
 */
export const isCommunityPointIssuanceEnabled = (env: CommunityPointIssuanceEnv | undefined): boolean =>
  env?.COMMUNITY_POINT_ISSUANCE_ENABLED === 'true' && (env.ENVIRONMENT === undefined || env.ENVIRONMENT === 'development');
