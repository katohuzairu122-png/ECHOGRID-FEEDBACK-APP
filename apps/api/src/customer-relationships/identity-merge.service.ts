import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { IdentityReconciliationService } from './identity-reconciliation.service';

/**
 * HFR-12F operator-assisted identity reconciliation: ISOLATED IMPLEMENTATION. No route calls this class and the execution path is closed in every deployed
 * environment (the control is honoured only where ENVIRONMENT is unset or `development`, exactly like Community Point issuance). It exists so the flow can
 * be reviewed, tested on disposable databases and then approved or rejected by the Owner. Nothing here ever deletes a customer, merges balances or edits a
 * ledger: execution only re-points a short, explicit list of business-level relationship rows from the retired record to the survivor and records exactly
 * which rows moved, so the move can be reversed.
 *
 * Required before execution (all enforced here AND, where possible, by the database): a clean dry-run plan, an ownership proof from the holder of EACH
 * identity (a recently consumed customer proof challenge for that customer), operator multi-factor step-up through an injected verifier (none exists in
 * production code, so execution fails closed until the Owner approves a facility), a second named approver, an audit row for every step, and a rollback
 * snapshot held for a window.
 */
export const IDENTITY_MERGE_CONTROL_KEY = 'IDENTITY_MERGE_EXECUTION_ENABLED';
export const isIdentityMergeExecutionEnabled = (env: { IDENTITY_MERGE_EXECUTION_ENABLED?: string | undefined; ENVIRONMENT?: string | undefined } | undefined): boolean =>
  env?.IDENTITY_MERGE_EXECUTION_ENABLED === 'true' && (env.ENVIRONMENT === undefined || env.ENVIRONMENT === 'development');

/** Business-level relationship rows that follow the person. Every OTHER table that references a customer blocks a merge while the retired record holds rows in it. */
export const MOVABLE_CUSTOMER_TABLES = [
  'business_customer_memberships', 'loyalty_accounts', 'loyalty_purchase_events', 'customer_onboarding_events', 'consent_grants', 'loyalty_program_progress',
] as const;
const MOVABLE = new Set<string>(MOVABLE_CUSTOMER_TABLES);
/** Security evidence that stays on the retired record as history (the ownership proofs themselves live here); it never blocks and is never moved. */
export const RETAINED_IN_PLACE_TABLES = ['customer_auth_challenges', 'customer_auth_events'] as const;
const RETAINED = new Set<string>(RETAINED_IN_PLACE_TABLES);
/** Default rollback window (days). A proposed default pending the Owner's decision. */
export const ROLLBACK_WINDOW_DAYS = 30;
/** How recent a consumed proof challenge must be. */
export const PROOF_MAX_AGE_MINUTES = 30;
const PROOF_PURPOSES = ['email_recovery', 'email_link', 'phone_attach', 'phone_change'];

/** Operator multi-factor step-up. Deliberately NOT implemented in production code: there is no operator MFA facility yet, so execution is unavailable. */
export interface OperatorStepUpVerifier { verify(userId: string): Promise<{ verifiedAt: Date } | null> }

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []);
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const err = (message: string, code: string, status: 409 | 422 | 403 | 404 = 409) => new AppError(message, status, code);
const digestOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export interface MergeCase { id: string; survivorCustomerId: string; retiredCustomerId: string; status: string }

export class IdentityMergeService {
  constructor(
    private readonly db: Database,
    private readonly options: { env?: { IDENTITY_MERGE_EXECUTION_ENABLED?: string | undefined; ENVIRONMENT?: string | undefined } | undefined; stepUp?: OperatorStepUpVerifier | undefined; now?: () => Date } = {},
  ) {}
  private now() { return (this.options.now ?? (() => new Date()))(); }

  /** Customer-referencing tables (from the live schema) where the retired customer holds rows and that are NOT in the movable list: each one blocks a merge. */
  async unclassifiedReferences(retiredId: string): Promise<string[]> {
    const tables = rowsOf(await this.db.execute(sql`
      select distinct c.conrelid::regclass::text as t, a.attname as col from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.contype = 'f' and c.confrelid = 'customers'::regclass and c.conrelid <> 'identity_merge_cases'::regclass`));
    const blocking: string[] = [];
    for (const { t, col } of tables.map((r) => ({ t: String(r.t), col: String(r.col) }))) {
      if ((MOVABLE.has(t) && col === 'customer_id') || RETAINED.has(t)) continue;
      if (!/^[a-z_]+$/.test(t) || !/^[a-z_]+$/.test(col)) continue; // identifiers come from the catalogue, never user input
      const hit = rowsOf(await this.db.execute(sql.raw(`select 1 as x from "${t}" where "${col}" = '${retiredId}'::uuid limit 1`)));
      if (hit.length) blocking.push(`${t}.${col}`);
    }
    return [...new Set(blocking)].sort();
  }

  private async audit(actorUserId: string, action: string, caseId: string, metadata: Record<string, unknown>) {
    await this.db.execute(sql`insert into audit_log (actor_user_id, action, entity_type, entity_id, metadata) values (${actorUserId}::uuid, ${action}, 'identity_merge_case', ${caseId}, ${JSON.stringify(metadata)}::jsonb)`);
  }

  private async load(caseId: string): Promise<Row> {
    if (!UUID.test(caseId)) throw err('Case not found.', 'NOT_FOUND', 404);
    const row = rowsOf(await this.db.execute(sql`select * from identity_merge_cases where id = ${caseId}::uuid`))[0];
    if (!row) throw err('Case not found.', 'NOT_FOUND', 404);
    return row;
  }

  async propose(operatorUserId: string, survivorId: string, retiredId: string, reason: string): Promise<MergeCase> {
    const plan = await new IdentityReconciliationService(this.db).plan(survivorId, retiredId);
    const blockers = [...plan.blockers];
    if (plan.retired.hasCredentials) blockers.push('retired_has_credentials');
    if (plan.retired.activeSessions > 0) blockers.push('retired_has_sessions');
    for (const ref of await this.unclassifiedReferences(retiredId)) blockers.push(`unclassified_reference:${ref}`);
    if (blockers.length > 0) throw err(`A merge cannot be proposed: ${[...new Set(blockers)].join(', ')}`, 'MERGE_BLOCKED', 409);
    const body = { survivor: plan.survivor, retired: plan.retired };
    const digest = digestOf(body);
    try {
      const row = rowsOf(await this.db.execute(sql`insert into identity_merge_cases (survivor_customer_id, retired_customer_id, reason, plan_digest, plan, proposed_by_user_id)
        values (${survivorId}::uuid, ${retiredId}::uuid, ${reason}, ${digest}, ${JSON.stringify(body)}::jsonb, ${operatorUserId}::uuid) returning id`))[0]!;
      await this.audit(operatorUserId, 'identity_merge.proposed', String(row.id), { planDigest: digest, survivorCustomerId: survivorId, retiredCustomerId: retiredId });
      return { id: String(row.id), survivorCustomerId: survivorId, retiredCustomerId: retiredId, status: 'proposed' };
    } catch (e) {
      const m = `${(e as Error).message} ${(e as { cause?: Error }).cause?.message ?? ''}`;
      if (m.includes('identity_merge_cases_open_retired_uq')) throw err('An open merge case already exists for this record.', 'MERGE_CASE_OPEN');
      if (m.includes('identity_merge_cases_reason_length')) throw err('Give a reason of 10 to 500 characters.', 'VALIDATION_ERROR', 422);
      throw e;
    }
  }

  /** Records the proof of ONE holder: a customer proof challenge for THAT customer, consumed within the last 30 minutes and never used for another case. */
  async recordOwnershipProof(operatorUserId: string, caseId: string, side: 'survivor' | 'retired', challengeId: string): Promise<void> {
    const c = await this.load(caseId);
    if (c.status !== 'proposed' && c.status !== 'approved') throw err('This case is closed.', 'CASE_CLOSED');
    if (!UUID.test(challengeId)) throw err('Proof not accepted.', 'PROOF_REJECTED', 422);
    const customerId = String(side === 'survivor' ? c.survivor_customer_id : c.retired_customer_id);
    const since = new Date(this.now().getTime() - PROOF_MAX_AGE_MINUTES * 60_000);
    const ok = rowsOf(await this.db.execute(sql`select id from customer_auth_challenges where id = ${challengeId}::uuid and customer_id = ${customerId}::uuid
      and purpose in (${sql.join(PROOF_PURPOSES.map((x) => sql`${x}`), sql`, `)}) and consumed_at is not null and consumed_at >= ${since}`))[0];
    if (!ok) throw err('Proof not accepted: it must be a recently completed verification by the holder of this identity.', 'PROOF_REJECTED', 422);
    try {
      if (side === 'survivor') await this.db.execute(sql`update identity_merge_cases set survivor_proof_challenge_id = ${challengeId}::uuid where id = ${caseId}::uuid`);
      else await this.db.execute(sql`update identity_merge_cases set retired_proof_challenge_id = ${challengeId}::uuid where id = ${caseId}::uuid`);
    } catch (e) {
      if (`${(e as Error).message} ${(e as { cause?: Error }).cause?.message ?? ''}`.includes('_proof_uq')) throw err('That verification was already used for another case.', 'PROOF_REUSED');
      throw e;
    }
    await this.audit(operatorUserId, `identity_merge.proof_${side}`, caseId, { challengeId });
  }

  async recordOperatorStepUp(operatorUserId: string, caseId: string): Promise<void> {
    await this.load(caseId);
    if (!this.options.stepUp) throw err('Operator multi-factor verification is not available in this environment.', 'MFA_UNAVAILABLE');
    const verified = await this.options.stepUp.verify(operatorUserId);
    if (!verified) throw err('Multi-factor verification failed.', 'MFA_REQUIRED', 403);
    await this.db.execute(sql`update identity_merge_cases set mfa_verified_at = ${verified.verifiedAt}, mfa_verified_by_user_id = ${operatorUserId}::uuid where id = ${caseId}::uuid`);
    await this.audit(operatorUserId, 'identity_merge.operator_mfa', caseId, {});
  }

  /** A DIFFERENT named user approves the exact plan that was proposed. The database also refuses the proposer. */
  async approve(approverUserId: string, caseId: string, expectedPlanDigest: string): Promise<void> {
    const c = await this.load(caseId);
    if (c.status !== 'proposed') throw err('This case cannot be approved.', 'CASE_STATE');
    if (String(c.proposed_by_user_id) === approverUserId) throw err('The approver must be a different person from the proposer.', 'APPROVER_MUST_DIFFER', 403);
    if (String(c.plan_digest) !== expectedPlanDigest) throw err('The plan changed; review it again.', 'PLAN_CHANGED');
    await this.db.execute(sql`update identity_merge_cases set status = 'approved', approved_by_user_id = ${approverUserId}::uuid, approved_at = ${this.now()} where id = ${caseId}::uuid`);
    await this.audit(approverUserId, 'identity_merge.approved', caseId, { planDigest: expectedPlanDigest });
  }

  async cancel(userId: string, caseId: string): Promise<void> {
    const c = await this.load(caseId);
    if (c.status !== 'proposed' && c.status !== 'approved') throw err('This case cannot be cancelled.', 'CASE_STATE');
    await this.db.execute(sql`update identity_merge_cases set status = 'cancelled' where id = ${caseId}::uuid`);
    await this.audit(userId, 'identity_merge.cancelled', caseId, {});
  }

  /** Re-points the explicit movable rows in ONE transaction, after re-checking the plan, the proofs, the MFA and the approval; records the snapshot. */
  async execute(operatorUserId: string, caseId: string): Promise<{ moved: Record<string, number> }> {
    if (!isIdentityMergeExecutionEnabled(this.options.env)) throw err('Identity merge execution is closed.', 'IDENTITY_MERGE_CLOSED');
    return this.db.transaction(async (tx) => {
      const t = tx as unknown as Database;
      const c = rowsOf(await t.execute(sql`select * from identity_merge_cases where id = ${caseId}::uuid for update`))[0];
      if (!c) throw err('Case not found.', 'NOT_FOUND', 404);
      if (c.status !== 'approved') throw err('Only an approved case can be executed.', 'CASE_STATE');
      if (!c.survivor_proof_challenge_id || !c.retired_proof_challenge_id) throw err('Both ownership proofs are required.', 'PROOF_REQUIRED');
      if (!c.mfa_verified_at || String(c.mfa_verified_by_user_id) !== operatorUserId) throw err('Operator multi-factor verification is required.', 'MFA_REQUIRED', 403);
      if (String(c.approved_by_user_id) === operatorUserId) throw err('The executor must differ from the approver.', 'APPROVER_MUST_DIFFER', 403);
      const survivor = String(c.survivor_customer_id); const retired = String(c.retired_customer_id);
      // Re-run the plan and the blockers NOW: the world may have changed since the proposal.
      const plan = await new IdentityReconciliationService(t).plan(survivor, retired);
      if (digestOf({ survivor: plan.survivor, retired: plan.retired }) !== String(c.plan_digest)) throw err('The data changed since the plan was approved.', 'PLAN_CHANGED');
      if (plan.blockers.length > 0 || (await new IdentityMergeService(t, this.options).unclassifiedReferences(retired)).length > 0) throw err('The merge is blocked.', 'MERGE_BLOCKED');
      const snapshot: Record<string, string[]> = {}; const moved: Record<string, number> = {};
      for (const table of MOVABLE_CUSTOMER_TABLES) {
        const ids = rowsOf(await t.execute(sql.raw(`update "${table}" set customer_id = '${survivor}'::uuid where customer_id = '${retired}'::uuid returning id`))).map((r) => String(r.id));
        snapshot[table] = ids; moved[table] = ids.length;
      }
      const expires = new Date(this.now().getTime() + ROLLBACK_WINDOW_DAYS * 86_400_000);
      await t.execute(sql`update identity_merge_cases set status = 'executed', executed_by_user_id = ${operatorUserId}::uuid, executed_at = ${this.now()}, rollback_snapshot = ${JSON.stringify(snapshot)}::jsonb, rollback_expires_at = ${expires} where id = ${caseId}::uuid`);
      await new IdentityMergeService(t, this.options).audit(operatorUserId, 'identity_merge.executed', caseId, { moved });
      return { moved };
    });
  }

  /** Exactly reverses the recorded move inside the window: the snapshot's row ids go back to the retired customer. */
  async rollback(operatorUserId: string, caseId: string): Promise<{ restored: Record<string, number> }> {
    return this.db.transaction(async (tx) => {
      const t = tx as unknown as Database;
      const c = rowsOf(await t.execute(sql`select * from identity_merge_cases where id = ${caseId}::uuid for update`))[0];
      if (!c) throw err('Case not found.', 'NOT_FOUND', 404);
      if (c.status !== 'executed') throw err('Only an executed case can be rolled back.', 'CASE_STATE');
      if (new Date(String(c.rollback_expires_at)) < this.now()) throw err('The rollback window has closed.', 'ROLLBACK_WINDOW_CLOSED');
      const snapshot = c.rollback_snapshot as Record<string, string[]>; const restored: Record<string, number> = {};
      for (const table of MOVABLE_CUSTOMER_TABLES) {
        const ids = (snapshot[table] ?? []).filter((id) => UUID.test(id));
        restored[table] = ids.length === 0 ? 0 : rowsOf(await t.execute(sql.raw(`update "${table}" set customer_id = '${String(c.retired_customer_id)}'::uuid where id in (${ids.map((i) => `'${i}'::uuid`).join(',')}) and customer_id = '${String(c.survivor_customer_id)}'::uuid returning id`))).length;
      }
      await t.execute(sql`update identity_merge_cases set status = 'rolled_back', rolled_back_by_user_id = ${operatorUserId}::uuid, rolled_back_at = ${this.now()} where id = ${caseId}::uuid`);
      await new IdentityMergeService(t, this.options).audit(operatorUserId, 'identity_merge.rolled_back', caseId, { restored });
      return { restored };
    });
  }
}
