/**
 * CCP-17 — sandbox isolation guard (pure; no I/O).
 *
 * Service-boundary rules for sandbox data. The database boundary (separate schema/role, row tags, RLS)
 * is a later persistence block; this module is the single place the service layer asks "may this
 * operation touch this data?" so a sandbox record can never reach a live path or a real provider.
 *
 *  - every record and every operation carries an explicit environment ('sandbox' | 'live');
 *  - an operation may only touch records of its own environment (fail closed on missing or unknown tags);
 *  - sandbox operations may never use real providers, real money, or real customer contact details;
 *  - live operations may never read sandbox records (no test data in live reports).
 */
export const ENVIRONMENTS = ['sandbox', 'live'] as const;
export type DataEnvironment = (typeof ENVIRONMENTS)[number];

export const SANDBOX_FORBIDDEN_CAPABILITIES = [
  'real_message_delivery',
  'real_payment',
  'real_wallet_issuance',
  'real_customer_contact_data',
  'paid_provider_call',
] as const;
export type SandboxForbiddenCapability = (typeof SANDBOX_FORBIDDEN_CAPABILITIES)[number];

export interface TaggedRecord { readonly id: string; readonly environment?: string | undefined }

export type GuardViolation = 'untagged_record' | 'unknown_environment' | 'cross_environment' | 'forbidden_in_sandbox';

export interface GuardResult { readonly allowed: boolean; readonly violations: readonly GuardViolation[]; readonly offendingIds: readonly string[] }

const isEnv = (v: unknown): v is DataEnvironment => (ENVIRONMENTS as readonly unknown[]).includes(v);

/** May an operation running in `operationEnv` touch all of `records`? */
export function checkRecordAccess(operationEnv: string, records: readonly TaggedRecord[]): GuardResult {
  if (!isEnv(operationEnv)) return { allowed: false, violations: ['unknown_environment'], offendingIds: [] };
  const violations = new Set<GuardViolation>();
  const offending: string[] = [];
  for (const r of records) {
    if (r.environment === undefined || r.environment === '') { violations.add('untagged_record'); offending.push(r.id); }
    else if (!isEnv(r.environment)) { violations.add('unknown_environment'); offending.push(r.id); }
    else if (r.environment !== operationEnv) { violations.add('cross_environment'); offending.push(r.id); }
  }
  const order: GuardViolation[] = ['untagged_record', 'unknown_environment', 'cross_environment', 'forbidden_in_sandbox'];
  return { allowed: violations.size === 0, violations: order.filter((v) => violations.has(v)), offendingIds: offending };
}

/** May an operation in `operationEnv` use `capability`? Sandbox refuses every real-world capability. */
export function checkCapability(operationEnv: string, capability: string): GuardResult {
  if (!isEnv(operationEnv)) return { allowed: false, violations: ['unknown_environment'], offendingIds: [] };
  if (operationEnv === 'sandbox' && (SANDBOX_FORBIDDEN_CAPABILITIES as readonly string[]).includes(capability))
    return { allowed: false, violations: ['forbidden_in_sandbox'], offendingIds: [] };
  // An unlisted capability in sandbox is refused too: the allowlist for sandbox is "nothing real".
  if (operationEnv === 'sandbox' && capability.startsWith('real_')) return { allowed: false, violations: ['forbidden_in_sandbox'], offendingIds: [] };
  return { allowed: true, violations: [], offendingIds: [] };
}

/** Throwing wrappers for service code. */
export class SandboxIsolationError extends Error {
  constructor(readonly result: GuardResult) { super(`Sandbox isolation: ${result.violations.join(', ')}`); this.name = 'SandboxIsolationError'; }
}
export function assertRecordAccess(operationEnv: string, records: readonly TaggedRecord[]): void {
  const r = checkRecordAccess(operationEnv, records);
  if (!r.allowed) throw new SandboxIsolationError(r);
}
export function assertCapability(operationEnv: string, capability: string): void {
  const r = checkCapability(operationEnv, capability);
  if (!r.allowed) throw new SandboxIsolationError(r);
}
