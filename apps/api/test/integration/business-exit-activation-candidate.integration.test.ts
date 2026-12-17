import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { buildDb, type Database } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { auditLog,businesses,businessExitPolicies,businessExitEvidence,businessExitOccurrences } from '../../src/db/schema';
import { eq } from 'drizzle-orm';
import { BusinessClosureService } from '../../src/business-closure/business-closure.service';
import { ExitActivationCandidateService } from '../../src/business-closure/exit-activation-candidate.service';

const url=process.env.DATABASE_URL;
const local=!!url&&['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname);

/** Synthetic operator authorization in the disposable migration-owner DB
 * ONLY. Never seed policy or evidence in the application runtime or production.
 * Review receipts are fixtures matching PCA-02; this is not real exit evidence. */
describe.skipIf(!local)('PCA-02-FINAL operator-only transaction and cohort candidate',()=>{
  let client:Client,db:Database,service:ExitActivationCandidateService;
  let businessId:string,otherBusiness:string,preparer:string,reviewer:string,evidenceId:string,policyVersion:string;
  let activeCustomer:string,leftCustomer:string,foreignCustomer:string,activeMembership:string,foreignMembership:string;
  const tag=randomUUID(),digest='a'.repeat(64);
  beforeAll(async()=>{
    client=new Client({connectionString:url});await client.connect();
    db=buildDb(client);service=new ExitActivationCandidateService(db);
    const repos=createRepositories(db);
    const admin=async(label:string)=>{
      const u=await repos.users.create({email:'exit-final-'+label+'-'+tag+'@example.test',fullName:label,passwordHash:'fixture',status:'active'});
      await client.query("update users set platform_role='admin' where id=$1",[u.id]);
      return u.id;
    };
    preparer=await admin('preparer');reviewer=await admin('reviewer');
    businessId=(await repos.businesses.create({name:'Exit Final '+tag,slug:'exit-final-'+tag})).id;
    otherBusiness=(await repos.businesses.create({name:'Other Final '+tag,slug:'exit-other-'+tag})).id;
    const member=async(bid:string,status:'active'|'left')=>{
      const c=await repos.customers.create({phone:'+1594'+String(Math.floor(Math.random()*9000000+1000000)),phoneVerifiedAt:new Date()});
      const m=await repos.customerMemberships.create({businessId:bid,customerId:c.id,status,onboardingSource:'pca-final-fixture'});
      if(status==='active')await repos.loyaltyAccounts.create({businessId:bid,customerId:c.id,membershipId:m.id,points:0});
      return {customer:c.id,membership:m.id};
    };
    const a=await member(businessId,'active'),l=await member(businessId,'left'),f=await member(otherBusiness,'active');
    activeCustomer=a.customer;activeMembership=a.membership;leftCustomer=l.customer;foreignCustomer=f.customer;foreignMembership=f.membership;
    await db.update(businesses).set({status:'archived',updatedAt:new Date()}).where(eq(businesses.id,businessId));
    const [b]=await db.select().from(businesses).where(eq(businesses.id,businessId));
    if(!b)throw Error('Fixture business missing');
    const obligations=await new BusinessClosureService(db).obligations(businessId);
    const [prep]=await db.insert(auditLog).values({businessId,actorUserId:preparer,entityType:'business_exit_assessment',entityId:businessId,action:'business.exit_assessment_prepared',
      metadata:{assessmentDigest:digest,nonbinding:true,facts:{businessId,businessStatus:'archived',businessUpdatedAt:b.updatedAt.toISOString(),obligations}}}).returning();
    if(!prep)throw Error('Fixture preparation missing');
    const [review]=await db.insert(auditLog).values({businessId,actorUserId:reviewer,entityType:'business_exit_assessment',entityId:prep.id,action:'business.exit_assessment_reviewed',
      metadata:{assessmentDigest:digest,nonbinding:true,decision:'acknowledged'}}).returning();
    if(!review)throw Error('Fixture review missing');
    policyVersion='TEST-EXIT-'+tag;
    await db.insert(businessExitPolicies).values({version:policyVersion,authorizationDigest:digest,effectiveAt:new Date(Date.now()-60000)});
    const [e]=await db.insert(businessExitEvidence).values({businessId,policyVersion,reason:'permanent_platform_exit',
      preparedReceiptId:prep.id,reviewedReceiptId:review.id,evidenceDigest:digest,dispositionDigest:digest,retentionDigest:digest,
      preparedBy:preparer,reviewedBy:reviewer}).returning();
    if(!e)throw Error('Fixture evidence missing');
    evidenceId=e.id;
  });
  afterAll(async()=>{await client?.end()});

  it('requires distinct current administrator authority and actual operator evidence',async()=>{
    await expect(service.activate(businessId,randomUUID(),reviewer)).rejects.toMatchObject({code:'EXIT_EVIDENCE_NOT_AUTHORIZED'});
    await expect(service.activate(businessId,evidenceId,preparer)).rejects.toMatchObject({code:'EXIT_AUTHORITY_DENIED'});
    await expect(service.activate(otherBusiness,evidenceId,reviewer)).rejects.toMatchObject({code:'EXIT_EVIDENCE_NOT_AUTHORIZED'});
    expect(await db.select().from(businessExitOccurrences).where(eq(businessExitOccurrences.businessId,businessId))).toHaveLength(0);
  });
  it('captures only current origin members, including zero balances, and revokes future cohort visibility',async()=>{
    const result=await service.activate(businessId,evidenceId,reviewer);
    expect(result.replayed).toBe(false);
    const again=await service.activate(businessId,evidenceId,reviewer);
    expect(again).toMatchObject({occurrenceId:result.occurrenceId,replayed:true});
    const cohort=await client.query('select membership_id from business_exit_cohort where occurrence_id=$1',[result.occurrenceId]);
    expect(cohort.rows).toEqual([{membership_id:activeMembership}]);
    expect(await service.hasCurrentCohortLink(result.occurrenceId,activeCustomer)).toBe(true);
    expect(await service.hasCurrentCohortLink(result.occurrenceId,leftCustomer)).toBe(false);
    expect(await service.hasCurrentCohortLink(result.occurrenceId,foreignCustomer)).toBe(false);
    await expect(client.query('insert into business_exit_cohort(occurrence_id,membership_id) values($1,$2)',[result.occurrenceId,foreignMembership])).rejects.toThrow(/Cohort must be captured/);
    await expect(client.query('update business_exit_evidence set evidence_digest=$2 where id=$1',[evidenceId,'b'.repeat(64)])).rejects.toThrow(/immutable/);
    const [b]=await db.select().from(businesses).where(eq(businesses.id,businessId));
    expect(b?.status).toBe('archived');
    const balance=await client.query('select points from loyalty_accounts where membership_id=$1',[activeMembership]);
    expect(balance.rows).toEqual([{points:0}]);
    expect(await service.reverse(result.occurrenceId,reviewer,'c'.repeat(64))).toMatchObject({replayed:false});
    expect(await service.hasCurrentCohortLink(result.occurrenceId,activeCustomer)).toBe(false);
    expect(await service.reverse(result.occurrenceId,reviewer,'c'.repeat(64))).toMatchObject({replayed:true});
    await expect(service.activate(businessId,evidenceId,reviewer)).rejects.toMatchObject({code:'EXIT_EVIDENCE_NOT_AUTHORIZED'});
  });
});
