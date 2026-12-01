import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { buildDb } from '../../src/db/client';
import { qualificationRuleVersions } from '../../src/db/schema';
import { eq } from 'drizzle-orm';
import { evaluateRuleForCustomer } from '../../src/qualification/qualification-evaluator';
import { ReferralService, CUSTOMER_REFERRAL_RULE_KEY } from '../../src/qualification/referral.service';
import { hashSpec, parseQualificationSpec } from '../../src/qualification/qualification-spec';
import { makeFixtures } from './helpers/tentaship-fixtures';

const url = process.env.DATABASE_URL;
if (url && !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('Disposable loopback PostgreSQL required.');
describe.skipIf(!url)('qualification evidence authority and lifecycle (PostgreSQL)', () => {
  let client: Client; let f: ReturnType<typeof makeFixtures>; let svc: ReferralService; let actor: string; let biz: string; const ruleIds: string[] = [];
  beforeAll(async () => { client = new Client({ connectionString: url }); await client.connect(); f = makeFixtures(client); svc = new ReferralService(f.db); actor = (await f.user('qualification-integrity')).id; biz = await f.business('qualification-integrity'); });
  afterAll(async () => { await f.q("update qualification_rule_versions set approval_state='retired',retired_at=now() where rule_key=$1 and approval_state='approved'", [CUSTOMER_REFERRAL_RULE_KEY]).catch(() => undefined); await f.q("update qualification_rule_versions set approval_state='retired',retired_at=now() where id=any($1::uuid[]) and approval_state='approved'", [ruleIds]).catch(() => undefined); await client?.end(); });
  async function rule(raw: unknown, key = f.key('integrity')) {
    const spec = parseQualificationSpec(raw);
    if (key === CUSTOMER_REFERRAL_RULE_KEY) await f.q("update qualification_rule_versions set approval_state='retired',retired_at=now() where rule_key=$1 and approval_state='approved'", [key]);
    const id = (await f.q("insert into qualification_rule_versions(rule_key,version,participant_type,spec,spec_hash,created_by_user_id) values($1,(select coalesce(max(version),0)+1 from qualification_rule_versions where rule_key=$1),'customer',$2,$3,$4) returning id", [key, spec, hashSpec(spec), actor]))[0].id as string;
    ruleIds.push(id);
    await f.q("update qualification_rule_versions set approval_state='approved',approved_at=now(),approved_by_user_id=$2 where id=$1", [id, actor]);
    return (await f.db.select().from(qualificationRuleVersions).where(eq(qualificationRuleVersions.id, id)))[0]!;
  }
  async function referral() {
    const referrer = await f.customer(); const customer = await f.customer();
    await f.q('update customers set phone_verified_at=now() where id=$1', [referrer]);
    const id = (await svc.attributeCustomerReferral({ referrerCustomerId: referrer, referredCustomerId: customer, provenanceRef: randomUUID() })).referralId;
    return { id, customer };
  }
  const referralSpec = { combinator: 'ANY', pathways: [{ metric: 'referral_attributed', threshold: 1 }] };
  it.each(['fraud_review', 'invalidated', 'expired', 'rejected'] as const)('does not reuse %s attribution as fresh qualification evidence', async state => {
    const r = await rule(referralSpec); const ref = await referral();
    expect((await evaluateRuleForCustomer(f.db, ref.customer, r, { consumerKind: 'badge' }))?.outcome.qualified).toBe(true);
    await svc.advance(ref.id, state, { reasonCode: 'synthetic_review', actorUserId: actor });
    expect((await evaluateRuleForCustomer(f.db, ref.customer, r, { consumerKind: 'badge' }))?.outcome.qualified).toBe(false);
  });
  it('applies the campaign window to attribution evidence using the stored time', async () => {
    const r = await rule(referralSpec); const ref = await referral();
    const at = (await f.q('select attributed_at from customer_referrals where id=$1', [ref.id]))[0].attributed_at as Date;
    expect((await evaluateRuleForCustomer(f.db, ref.customer, r, { consumerKind: 'campaign', between: { start: new Date(at.getTime() + 1), end: new Date(at.getTime() + 10000) } }))?.outcome.qualified).toBe(false);
    expect((await evaluateRuleForCustomer(f.db, ref.customer, r, { consumerKind: 'campaign', between: { start: at, end: new Date(at.getTime() + 10000) } }))?.outcome.qualified).toBe(true);
  });
  it('revalidates a captured approved rule after it is retired', async () => {
    const r = await rule(referralSpec); const ref = await referral();
    await f.q("update qualification_rule_versions set approval_state='retired',retired_at=now() where id=$1", [r.id]);
    expect(await evaluateRuleForCustomer(f.db, ref.customer, r, { consumerKind: 'badge' })).toBeNull();
  });
  it('cannot fabricate verification through the generic lifecycle command', async () => {
    const r = await rule({ combinator: 'ALL', pathways: [{ metric: 'recorded_purchases', threshold: 1 }] }, CUSTOMER_REFERRAL_RULE_KEY);
    const ref = await referral(); await svc.advance(ref.id, 'pending_qualification');
    await expect(svc.advance(ref.id, 'verified', { ruleVersionId: r.id, evidence: { purchaseEvidenceIds: [randomUUID()], evidenceLevel: 'recorded' } })).rejects.toBeDefined();
    expect((await svc.currentState(ref.id))?.eventType).toBe('pending_qualification');
    expect(await f.q('select * from qualification_evidence_consumptions where consumer_ref=$1', [ref.id])).toHaveLength(0);
  });
  it('pending-deletion customers cannot qualify from otherwise valid recorded purchases', async () => {
    const r = await rule({ combinator: 'ANY', pathways: [{ metric: 'recorded_purchases', threshold: 1 }] });
    const customer = await f.customer({ businessId: biz, purchase: true });
    expect((await evaluateRuleForCustomer(f.db, customer, r, { consumerKind: 'badge' }))?.outcome.qualified).toBe(true);
    await f.q("insert into customer_deletion_requests(customer_id,requested_at,scheduled_for) values($1,now(),now()+interval '30 days')", [customer]);
    expect(await evaluateRuleForCustomer(f.db, customer, r, { consumerKind: 'badge' })).toBeNull();
  });
  it('purchase evidence cannot borrow another customer account or membership', async () => {
    const r = await rule({ combinator: 'ANY', pathways: [{ metric: 'recorded_purchases', threshold: 1 }] });
    const customer = await f.customer(); const other = await f.customer({ businessId: biz, purchase: true });
    const [pe] = await f.q('select * from loyalty_purchase_events where customer_id=$1 limit 1', [other]);
    await f.q('insert into loyalty_purchase_events(business_id,customer_id,membership_id,loyalty_account_id,idempotency_key,qualifying_amount) values($1,$2,$3,$4,$5,20)', [biz, customer, pe.membership_id, pe.loyalty_account_id, randomUUID()]);
    expect((await evaluateRuleForCustomer(f.db, customer, r, { consumerKind: 'badge' }))?.outcome.qualified).toBe(false);
  });
  it('relative referral windows and campaign boundaries intersect instead of widening each other', async () => {
    const r = await rule({ combinator: 'ANY', pathways: [{ metric: 'referral_attributed', threshold: 1, windowDays: 1 }] });
    const referrer = await f.customer(); const customer = await f.customer();
    const [ref] = await f.q("insert into customer_referrals(referral_type,referring_customer_id,referred_customer_id,provenance_kind,provenance_ref,attributed_at) values('customer_referral',$1,$2,'customer_referral_token',$3,now()-interval '2 days') returning id,attributed_at", [referrer, customer, randomUUID()]);
    await f.q("insert into customer_referral_events(referral_id,seq,event_type) values($1,1,'attributed')", [ref.id]);
    const at = ref.attributed_at as Date;
    expect((await evaluateRuleForCustomer(f.db, customer, r, { consumerKind: 'campaign', between: { start: new Date(at.getTime()-1000), end: new Date(at.getTime()+1000) } }))?.outcome.qualified).toBe(false);
  });
  it('the generic verified command consumes only measured evidence and remains idempotent', async () => {
    const r = await rule({ combinator: 'ALL', pathways: [{ metric: 'recorded_purchases', threshold: 1 }] }, CUSTOMER_REFERRAL_RULE_KEY);
    const ref = await referral();
    const m = (await f.q("insert into business_customer_memberships(customer_id,business_id,status) values($1,$2,'active') returning id", [ref.customer, biz]))[0].id;
    const a = (await f.q('insert into loyalty_accounts(customer_id,business_id,membership_id) values($1,$2,$3) returning id', [ref.customer, biz, m]))[0].id;
    const purchase = (await f.q('insert into loyalty_purchase_events(business_id,customer_id,membership_id,loyalty_account_id,idempotency_key,qualifying_amount) values($1,$2,$3,$4,$5,20) returning id', [biz, ref.customer, m, a, randomUUID()]))[0].id;
    expect(await svc.advance(ref.id, 'verified', { evidence: { forged: true } })).toMatchObject({ eventType: 'verified', created: true });
    expect(await svc.advance(ref.id, 'verified')).toMatchObject({ eventType: 'verified', created: false });
    const [event] = await f.q("select evidence,rule_version_id from customer_referral_events where referral_id=$1 and event_type='verified'", [ref.id]);
    expect(event.rule_version_id).toBe(r.id); expect(event.evidence).not.toHaveProperty('forged');
    expect(event.evidence.purchaseEvidenceIds).toEqual([purchase]);
    expect(await f.q('select * from qualification_evidence_consumptions where consumer_ref=$1', [ref.id])).toHaveLength(1);
  });
  it('current rule approval stays locked until the consumer transaction completes', async () => {
    const r = await rule(referralSpec); const ref = await referral();
    const reading = new Client({ connectionString: url }); const retiring = new Client({ connectionString: url });
    await reading.connect(); await retiring.connect(); await reading.query('begin');
    let pending: Promise<unknown> | undefined;
    try {
      expect((await evaluateRuleForCustomer(buildDb(reading), ref.customer, r, { consumerKind: 'badge' }))?.outcome.qualified).toBe(true);
      const pid = (await retiring.query('select pg_backend_pid() pid')).rows[0].pid;
      pending = retiring.query("update qualification_rule_versions set approval_state='retired',retired_at=now() where id=$1", [r.id]);
      let waiting = false; const deadline = Date.now()+5000;
      while (!waiting && Date.now()<deadline) {
        waiting = (await f.q("select wait_event_type='Lock' waiting from pg_stat_activity where pid=$1", [pid]))[0]?.waiting === true;
        if (!waiting) await new Promise(resolve => setTimeout(resolve,10));
      }
      expect(waiting).toBe(true); await reading.query('commit'); await pending;
      expect(await evaluateRuleForCustomer(f.db, ref.customer, r, { consumerKind: 'badge' })).toBeNull();
    } finally { await reading.query('rollback'); await pending; await reading.end(); await retiring.end(); }
  });

});
