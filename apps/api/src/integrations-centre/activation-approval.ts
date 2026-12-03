import type { ProviderDefinition } from './integration-registry';

/**
 * CCP-OD-05 (Owner ruling 2026-12-03): demand-driven paid-provider activation. PURE: no clock, database, environment, network or randomness.
 *
 * A paid provider may be activated only when a separate Owner approval record exists for it that states ALL of: the approved provider cost, a credential REFERENCE
 * (a name in the secret store, never a secret), a usage limit, an explicit live-activation instruction, and the demand that justifies it. Nothing is activated
 * automatically and nothing is approved here: `PROVIDER_ACTIVATION_APPROVALS` is EMPTY, so every provider stays unactivated until the Owner records one and releases
 * that change. Money-moving providers can never be approved (no financial functionality). Existing authorised transactional services are not touched by this module.
 */
export interface ProviderActivationApproval {
  readonly providerId: string;
  readonly approvedBy: string;
  readonly approvedAt: string;
  readonly monthlyCostCeilingCents: number;
  readonly usageLimit: { readonly unit: string; readonly perMonth: number };
  readonly credentialRef: string;
  readonly liveActivation: true;
  readonly demandEvidence: string;
}

export type ApprovalProblem =
  | 'unknown_provider' | 'money_provider_blocked' | 'no_approval' | 'approver_missing' | 'approval_date_invalid'
  | 'cost_not_approved' | 'usage_limit_missing' | 'credential_reference_invalid' | 'live_activation_not_explicit' | 'demand_evidence_missing';

export interface ApprovalCheck { readonly ok: boolean; readonly problems: readonly ApprovalProblem[] }

const REF = /^[a-z][a-z0-9_.-]{2,63}$/;
const SECRET_SHAPE = /(sk_|pk_|xox[a-z]-|ghp_|AKIA|eyJ[a-zA-Z0-9_-]{10,}|:\/\/[^/]*:[^/]*@|[A-Za-z0-9+/]{32,}={0,2})/;
const positiveInt = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;

export function checkActivationApproval(catalogue: readonly ProviderDefinition[], providerId: string, approvals: readonly ProviderActivationApproval[]): ApprovalCheck {
  const provider = catalogue.find((p) => p.id === providerId);
  if (!provider) return { ok: false, problems: ['unknown_provider'] };
  if (provider.movesMoney) return { ok: false, problems: ['money_provider_blocked'] };
  const matches = approvals.filter((a) => a.providerId === providerId);
  if (matches.length !== 1) return { ok: false, problems: ['no_approval'] }; // none, or ambiguous: never pick one
  const a = matches[0]!;
  const problems: ApprovalProblem[] = [];
  if (!a.approvedBy || !a.approvedBy.trim()) problems.push('approver_missing');
  if (!/^\d{4}-\d{2}-\d{2}T/.test(a.approvedAt) || Number.isNaN(Date.parse(a.approvedAt))) problems.push('approval_date_invalid');
  if (!positiveInt(a.monthlyCostCeilingCents)) problems.push('cost_not_approved');
  if (!a.usageLimit || !a.usageLimit.unit || !positiveInt(a.usageLimit.perMonth)) problems.push('usage_limit_missing');
  if (typeof a.credentialRef !== 'string' || SECRET_SHAPE.test(a.credentialRef) || !REF.test(a.credentialRef)) problems.push('credential_reference_invalid');
  if ((a.liveActivation as unknown) !== true) problems.push('live_activation_not_explicit');
  if (!a.demandEvidence || !a.demandEvidence.trim()) problems.push('demand_evidence_missing');
  return { ok: problems.length === 0, problems };
}

/** Empty on purpose: no paid provider cost, credential, usage limit or live activation has been approved. */
export const PROVIDER_ACTIVATION_APPROVALS: readonly ProviderActivationApproval[] = Object.freeze([]);

export const isProviderActivationApproved = (catalogue: readonly ProviderDefinition[], providerId: string, approvals: readonly ProviderActivationApproval[] = PROVIDER_ACTIVATION_APPROVALS): boolean =>
  checkActivationApproval(catalogue, providerId, approvals).ok;
