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
/** How recent a consumed proof challenge must be: when recorded AND again inside the execution transaction (R01B). */
export const PROOF_MAX_AGE_MINUTES = 30;
/** How recent the operator's multi-factor verification must be at execution and at an emergency rollback (R01B/R01C). The database enforces the same 15 minutes. */
export const MFA_MAX_AGE_MINUTES = 15;
const PROOF_PURPOSES = ['email_recovery', 'email_link', 'phone_attach', 'phone_change'];

/** Operator multi-factor step-up. Deliberately NOT implemented in production code: there is no operator MFA facility yet, so execution is unavailable. */
export interface OperatorStepUpVerifier { verify(userId: string): Promise<{ verifiedAt: Date } | null> }

/** Whether an operator holds a named permission. Like the step-up, NO production implementation exists yet: without one a rollback is refused (fail closed). */
export type MergePermission = 'identity_merge:rollback';
export interface OperatorAuthorizer { can(userId: string, permission: MergePermission): Promise<boolean> }

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []);
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const err = (message: string, code: string, status: 409 | 422 | 403 | 404 = 409) => new AppError(message, status, code);
const digestOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export interface MergeCase { id: string; survivorCustomerId: string; retiredCustomerId: string; status: string }

export class IdentityMergeService {
  constructor(
    private readonly db: Database,
    private readonly options: { env?: { IDENTITY_MERGE_EXECUTION_ENABLED?: string | undefined; ENVIRONMENT?: string | undefined } | undefined; stepUp?: OperatorStepUpVerifier | undefined; authorizer?: OperatorAuthorizer | undefined; now?: () => Date } = {},
  ) {}
  private now() { return (this.options.now ?? (() => new Date()))(); }

  /** MFA evidence must not be in the future and at most MFA_MAX_AGE_MINUTES old (the boundary itself is still fresh). */
  private mfaFresh(verifiedAt: Date, at: Date = this.now()): boolean {
    const age = at.getTime() - verifiedAt.getTime();
    return age >= 0 && age <= MFA_MAX_AGE_MINUTES * 60_000;
  }

  /** Re-reads one holder's proof challenge: it must belong to that customer, be a proof purpose, and have been consumed within the last PROOF_MAX_AGE_MINUTES. */
  private async proofFresh(t: Database, challengeId: unknown, customerId: string, at: Date): Promise<boolean> {
    if (typeof challengeId !== 'string' || !UUID.test(challengeId)) return false;
    const row = rowsOf(await t.execute(sql`select consumed_at from customer_auth_challenges where id = ${challengeId}::uuid and customer_id = ${customerId}::uuid
      and purpose in (${sql.join(PROOF_PURPOSES.map((x) => sql`${x}`), sql`, `)}) and consumed_at is not null`))[0];
    if (!row) return false;
    const age = at.getTime() - new Date(String(row.consumed_at)).getTime();
    return age >= 0 && age <= PROOF_MAX_AGE_MINUTES * 60_000;
  }

  /** Counts of rows hanging off the moved memberships and accounts (every foreign key to them, from the live catalogue). A change after the merge means activity a rollback must not orphan. */
  private async dependentCounts(t: Database, snapshot: Record<string, string[]>): Promise<Record<string, number>> {
    const parents: Array<[string, string[]]> = [['loyalty_accounts', snapshot.loyalty_accounts ?? []], ['business_customer_memberships', snapshot.business_customer_memberships ?? []]];
    const counts: Record<string, number> = {};
    for (const [parent, ids] of parents) {
      const safe = ids.filter((id) => UUID.test(id));
      if (safe.length === 0) continue;
      const fks = rowsOf(await t.execute(sql`select distinct c.conrelid::regclass::text as t, a.attname as col from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey) where c.contype = 'f' and c.confrelid = ${parent}::regclass`));
      for (const fk of fks) {
        const table = String(fk.t); const col = String(fk.col);
        if (!/^[a-z_]+$/.test(table) || !/^[a-z_]+$/.test(col)) continue;
        const n = Number(rowsOf(await t.execute(sql.raw(`select count(*)::int as n from "${table}" where "${col}" in (${safe.map((i) => `'${i}'::uuid`).join(',')})`)))[0]?.n ?? 0);
        counts[`${table}.${col}`] = n;
      }
    }
    return counts;
  }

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

  /** The operator who completes the step-up is the one who will EXECUTE, so they must be neither the proposer nor the approver. Renewing it later replaces the earlier verification. */
  async recordOperatorStepUp(operatorUserId: string, caseId: string): Promise<void> {
    const c = await this.load(caseId);
    if (c.status !== 'proposed' && c.status !== 'approved') throw err('This case is closed.', 'CASE_CLOSED');
    if (String(c.proposed_by_user_id) === operatorUserId || (c.approved_by_user_id && String(c.approved_by_user_id) === operatorUserId)) {
      throw err('The executing operator must differ from the proposer and the approver.', 'SEPARATION_OF_DUTIES', 403);
    }
    if (!this.options.stepUp) throw err('Operator multi-factor verification is not available in this environment.', 'MFA_UNAVAILABLE');
    const verified = await this.options.stepUp.verify(operatorUserId);
    if (!verified) throw err('Multi-factor verification failed.', 'MFA_REQUIRED', 403);
    if (!this.mfaFresh(verified.verifiedAt)) throw err('The multi-factor verification is not current.', 'MFA_EXPIRED', 403);
    await this.db.execute(sql`update identity_merge_cases set mfa_verified_at = ${verified.verifiedAt}, mfa_verified_by_user_id = ${operatorUserId}::uuid where id = ${caseId}::uuid`);
    await this.audit(operatorUserId, 'identity_merge.operator_mfa', caseId, {});
  }

  /** A DIFFERENT named user approves the exact plan that was proposed. The database also refuses the proposer. */
  async approve(approverUserId: string, caseId: string, expectedPlanDigest: string): Promise<void> {
    const c = await this.load(caseId);
    if (c.status !== 'proposed') throw err('This case cannot be approved.', 'CASE_STATE');
    if (String(c.proposed_by_user_id) === approverUserId) throw err('The approver must be a different person from the proposer.', 'APPROVER_MUST_DIFFER', 403);
    if (c.mfa_verified_by_user_id && String(c.mfa_verified_by_user_id) === approverUserId) throw err('The approver cannot be the executing operator.', 'SEPARATION_OF_DUTIES', 403);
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
    const at = this.now(); // ONE instant for every freshness decision and the recorded execution time
    return this.db.transaction(async (tx) => {
      const t = tx as unknown as Database;
      const c = rowsOf(await t.execute(sql`select * from identity_merge_cases where id = ${caseId}::uuid for update`))[0];
      if (!c) throw err('Case not found.', 'NOT_FOUND', 404);
      if (c.status !== 'approved') throw err('Only an approved case can be executed.', 'CASE_STATE');
      if (!c.survivor_proof_challenge_id || !c.retired_proof_challenge_id) throw err('Both ownership proofs are required.', 'PROOF_REQUIRED');
      if (String(c.proposed_by_user_id) === operatorUserId || String(c.approved_by_user_id) === operatorUserId) throw err('The executor must differ from the proposer and the approver.', 'EXECUTOR_MUST_DIFFER', 403);
      if (!c.mfa_verified_at || String(c.mfa_verified_by_user_id) !== operatorUserId) throw err('Operator multi-factor verification is required.', 'MFA_REQUIRED', 403);
      // R01B: evidence is judged NOW, inside the transaction. Expired evidence must be renewed (record the proofs and the step-up again) before execution.
      if (!this.mfaFresh(new Date(String(c.mfa_verified_at)), at)) throw err('The multi-factor verification has expired; verify again.', 'MFA_EXPIRED', 403);
      const survivor = String(c.survivor_customer_id); const retired = String(c.retired_customer_id);
      if (!(await this.proofFresh(t, c.survivor_proof_challenge_id, survivor, at)) || !(await this.proofFresh(t, c.retired_proof_challenge_id, retired, at))) {
        throw err('An ownership proof has expired or is no longer valid; both holders must verify again.', 'PROOF_EXPIRED', 422);
      }
      // Re-run the plan and the blockers NOW: the world may have changed since the proposal.
      const plan = await new IdentityReconciliationService(t).plan(survivor, retired);
      if (digestOf({ survivor: plan.survivor, retired: plan.retired }) !== String(c.plan_digest)) throw err('The data changed since the plan was approved.', 'PLAN_CHANGED');
      if (plan.blockers.length > 0 || (await new IdentityMergeService(t, this.options).unclassifiedReferences(retired)).length > 0) throw err('The merge is blocked.', 'MERGE_BLOCKED');
      const snapshot: Record<string, string[]> = {}; const moved: Record<string, number> = {};
      for (const table of MOVABLE_CUSTOMER_TABLES) {
        const ids = rowsOf(await t.execute(sql.raw(`update "${table}" set customer_id = '${survivor}'::uuid where customer_id = '${retired}'::uuid returning id`))).map((r) => String(r.id));
        snapshot[table] = ids; moved[table] = ids.length;
      }
      const expires = new Date(at.getTime() + ROLLBACK_WINDOW_DAYS * 86_400_000);
      const dependents = await this.dependentCounts(t, snapshot);
      await t.execute(sql`update identity_merge_cases set status = 'executed', executed_by_user_id = ${operatorUserId}::uuid, executed_at = ${at}, rollback_snapshot = ${JSON.stringify(snapshot)}::jsonb, rollback_dependents = ${JSON.stringify(dependents)}::jsonb, rollback_expires_at = ${expires} where id = ${caseId}::uuid`);
      await new IdentityMergeService(t, this.options).audit(operatorUserId, 'identity_merge.executed', caseId, { moved });
      return { moved };
    });
  }

  /**
   * Governed EMERGENCY rollback (R01C). Deliberately NOT gated by the execution control: closing new merges must never trap an already-executed merge. It still needs, in
   * order: a justification, an operator holding `identity_merge:rollback`, a FRESH operator MFA of its own, then inside one locked transaction an executed case within its
   * window whose moved rows are all still with the survivor and whose dependents (activity under the moved accounts and memberships) have not changed. It only re-points the
   * recorded rows back; no row, balance, reward or history is deleted or altered, and the case itself becomes final evidence (database guard).
   */
  async rollback(operatorUserId: string, caseId: string, justification: string): Promise<{ restored: Record<string, number> }> {
    const reason = typeof justification === 'string' ? justification.trim() : '';
    if (reason.length < 10 || reason.length > 500) throw err('Give a justification of 10 to 500 characters.', 'VALIDATION_ERROR', 422);
    if (!this.options.authorizer || !(await this.options.authorizer.can(operatorUserId, 'identity_merge:rollback'))) throw err('You are not permitted to roll back an identity merge.', 'PERMISSION_DENIED', 403);
    if (!this.options.stepUp) throw err('Operator multi-factor verification is not available in this environment.', 'MFA_UNAVAILABLE');
    const verified = await this.options.stepUp.verify(operatorUserId);
    if (!verified) throw err('Multi-factor verification failed.', 'MFA_REQUIRED', 403);
    const at = this.now();
    if (!this.mfaFresh(verified.verifiedAt, at)) throw err('The multi-factor verification is not current.', 'MFA_EXPIRED', 403);
    return this.db.transaction(async (tx) => {
      const t = tx as unknown as Database;
      const c = rowsOf(await t.execute(sql`select * from identity_merge_cases where id = ${caseId}::uuid for update`))[0];
      if (!c) throw err('Case not found.', 'NOT_FOUND', 404);
      if (c.status !== 'executed') throw err('Only an executed case can be rolled back.', 'CASE_STATE');
      if (new Date(String(c.rollback_expires_at)) < at) throw err('The rollback window has closed.', 'ROLLBACK_WINDOW_CLOSED');
      const snapshot = c.rollback_snapshot as Record<string, string[]>; const survivor = String(c.survivor_customer_id); const retired = String(c.retired_customer_id);
      // Never partial and never destructive: every recorded row must still be with the survivor, and nothing may have been added under the moved accounts or memberships.
      for (const table of MOVABLE_CUSTOMER_TABLES) {
        const ids = (snapshot[table] ?? []).filter((id) => UUID.test(id));
        if (ids.length === 0) continue;
        const still = Number(rowsOf(await t.execute(sql.raw(`select count(*)::int as n from "${table}" where id in (${ids.map((i) => `'${i}'::uuid`).join(',')}) and customer_id = '${survivor}'::uuid`)))[0]?.n ?? 0);
        if (still !== ids.length) throw err('A moved record has changed since the merge; the rollback is refused and needs manual review.', 'ROLLBACK_CONFLICT');
      }
      const now = await this.dependentCounts(t, snapshot); const then = (c.rollback_dependents ?? {}) as Record<string, number>;
      const keys = new Set([...Object.keys(now), ...Object.keys(then)]);
      for (const k of keys) if ((now[k] ?? 0) !== (then[k] ?? 0)) throw err('There has been activity under the merged records since the merge; the rollback is refused and needs manual review.', 'ROLLBACK_CONFLICT');
      const restored: Record<string, number> = {};
      for (const table of MOVABLE_CUSTOMER_TABLES) {
        const ids = (snapshot[table] ?? []).filter((id) => UUID.test(id));
        restored[table] = ids.length === 0 ? 0 : rowsOf(await t.execute(sql.raw(`update "${table}" set customer_id = '${retired}'::uuid where id in (${ids.map((i) => `'${i}'::uuid`).join(',')}) and customer_id = '${survivor}'::uuid returning id`))).length;
      }
      await t.execute(sql`update identity_merge_cases set status = 'rolled_back', rolled_back_by_user_id = ${operatorUserId}::uuid, rolled_back_at = ${at}, rollback_justification = ${reason},
        rollback_mfa_verified_at = ${verified.verifiedAt}, rollback_mfa_verified_by_user_id = ${operatorUserId}::uuid where id = ${caseId}::uuid`);
      // The audit row carries counts and a digest of the justification, never its text (free text can hold personal data); the text lives on the case.
      await new IdentityMergeService(t, this.options).audit(operatorUserId, 'identity_merge.rolled_back', caseId, { restored, justificationDigest: digestOf(reason).slice(0, 16), justificationLength: reason.length });
      return { restored };
    });
  }
}
