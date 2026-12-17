import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { signAccessToken } from '../../src/auth/jwt';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { BusinessClosureService } from '../../src/business-closure/business-closure.service';
import type { ExitGovernanceService } from '../../src/business-closure/exit-governance.service';
import { platformBusinessClosureRoutes } from '../../src/platform/business-closure.routes';

const url=process.env.DATABASE_URL;
const runtimeUrl=process.env.APP_RUNTIME_DATABASE_URL??url;
const local=(v:string|undefined)=>!!v&&['localhost','127.0.0.1','[::1]'].includes(new URL(v).hostname);
const secret='pca-02-disposable-fixture';
const app=new Hono<{Bindings:Bindings}>();
app.route('/api/v1/platform/business-closure',platformBusinessClosureRoutes);
app.onError(errorHandler);
async function call<T=unknown>(businessId:string,token?:string,suffix='',body?:unknown){
  const tasks:Promise<unknown>[]=[];
  const headers=new Headers();
  if(token)headers.set('Authorization','Bearer '+token);
  if(body!==undefined)headers.set('Content-Type','application/json');
  const env={HYPERDRIVE:{connectionString:runtimeUrl},JWT_ACCESS_SECRET:secret} as unknown as Bindings;
  const init:RequestInit={method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})};
  const r=await app.request('/api/v1/platform/business-closure/business/'+businessId+'/assessment'+suffix,init,env,
    {waitUntil:(p:Promise<unknown>)=>{tasks.push(p)},passThroughOnException:()=>{},props:{}});
  await Promise.all(tasks);
  const json=await r.json().catch(()=>null) as {data?:T}|null;
  return {status:r.status,data:json?.data,cache:r.headers.get('cache-control'),text:JSON.stringify(json)};
}
type Assessment=Awaited<ReturnType<ExitGovernanceService['assessment']>>;
type Receipt={receiptId:string;replayed:boolean;processing:'blocked';verifiedExit?:false;decision?:string};

describe.skipIf(!local(url)||!local(runtimeUrl))('PCA-02 exit assessment and independent nonbinding review',()=>{
  let client:Client;
  let businessId:string,otherBusiness:string,ownerId:string;
  let preparer:string,reviewer:string,support:string,conflicted:string;
  const tag=randomUUID();
  beforeAll(async()=>{
    client=new Client({connectionString:url});await client.connect();
    const db=buildDb(client),repos=createRepositories(db);
    const user=async(label:string,role:string)=>{
      const u=await repos.users.create({email:'exit-'+label+'-'+tag+'@example.test',fullName:label,passwordHash:'fixture',status:'active'});
      await client.query('update users set platform_role=$2 where id=$1',[u.id,role]);
      return {id:u.id,token:await signAccessToken(u.id,secret)};
    };
    const a=await user('preparer','admin'),b=await user('reviewer','admin'),s=await user('support','support'),o=await user('owner','admin');
    preparer=a.token;reviewer=b.token;support=s.token;conflicted=o.token;ownerId=o.id;
    const name='Exit fixture '+tag;
    businessId=(await repos.businesses.create({name,slug:'exit-'+tag,createdBy:ownerId})).id;
    otherBusiness=(await repos.businesses.create({name:'Other '+tag,slug:'other-exit-'+tag})).id;
    const roles=await new RoleProvisioningService(repos).seedDefaultRoles(businessId,ownerId);
    await repos.userBusinessRoles.grant({businessId,userId:ownerId,roleId:roles.Owner,branchId:null,createdBy:ownerId});
    for(const status of ['active','active','left'] as const){
      const customer=await repos.customers.create({phone:'+1595'+String(Math.floor(Math.random()*9000000+1000000)),phoneVerifiedAt:new Date(),fullName:'Private fixture '+tag});
      const m=await repos.customerMemberships.create({businessId,customerId:customer.id,status,onboardingSource:'pca02-fixture'});
      if(status==='active')await repos.loyaltyAccounts.create({businessId,customerId:customer.id,membershipId:m.id,points:0});
    }
    await new BusinessClosureService(db).file(businessId,name,{actorUserId:ownerId});
  });
  afterAll(async()=>{await client?.end()});
  it('counts current members regardless of points, but never declares a historical cohort',async()=>{
    const r=await call<Assessment>(businessId,preparer);
    expect(r.status).toBe(200);expect(r.cache).toBe('private, no-store');
    expect(r.data).toMatchObject({businessId,businessStatus:'active',signal:'pending_request',historicalCohort:'not_established',processing:'blocked',verifiedExit:false,continuityEnabled:false,
      inventory:{currentMembers:2,issuedUnconfirmedRewards:0,currentMembersWithoutIssuedRewards:2}});
    expect(r.data?.closureBlockers).toContain('CLOSURE_POLICY_NOT_APPROVED');
    expect(r.text).not.toMatch(/Private fixture|@example\.test|customerId|phone/);
    expect((await call(businessId)).status).toBe(401);
    expect((await call(businessId,support)).status).toBe(403);
  });
  it('prepares once, denies self-review and conflicts, and records an independent review without processing',async()=>{
    const assessment=(await call<Assessment>(businessId,preparer)).data!;
    const body={assessmentDigest:assessment.assessmentDigest};
    expect((await call(businessId,conflicted,'/prepare',body)).status).toBe(403);
    expect((await call(businessId,preparer,'/prepare',{assessmentDigest:'a'.repeat(64)})).status).toBe(409);
    const attempts=await Promise.all([call<Receipt>(businessId,preparer,'/prepare',body),call<Receipt>(businessId,preparer,'/prepare',body)]);
    expect(attempts.map(x=>x.status)).toEqual([200,200]);
    expect(attempts[0]!.data!.receiptId).toBe(attempts[1]!.data!.receiptId);
    expect(attempts.map(x=>x.data!.replayed).sort()).toEqual([false,true]);
    const receipt=attempts[0]!.data!.receiptId;
    const reviewPath='/'+receipt+'/review';
    const reviewBody={...body,decision:'acknowledged'};
    expect((await call(businessId,preparer,reviewPath,reviewBody)).status).toBe(403);
    expect((await call(otherBusiness,reviewer,reviewPath,reviewBody)).status).toBe(404);
    const reviewed=await call<Receipt>(businessId,reviewer,reviewPath,reviewBody);
    expect(reviewed.status).toBe(200);
    expect(reviewed.data).toMatchObject({decision:'acknowledged',processing:'blocked',verifiedExit:false,replayed:false});
    expect((await call<Receipt>(businessId,reviewer,reviewPath,reviewBody)).data).toMatchObject({replayed:true,receiptId:reviewed.data!.receiptId});
    expect((await call(businessId,reviewer,reviewPath,{...body,decision:'needs_investigation'})).status).toBe(409);
    expect((await call<Assessment>(businessId,preparer)).data).toEqual(assessment);
    const result=await client.query("select action,count(*)::int as n from audit_log where business_id=$1 and action in ('business.exit_assessment_prepared','business.exit_assessment_reviewed') group by action",[businessId]);
    expect(result.rows).toHaveLength(2);expect(result.rows.every(x=>x.n===1)).toBe(true);
  });
  it('does not treat archived status as permanent exit or allow an ordinary active business to prepare',async()=>{
    const ordinary=(await call<Assessment>(otherBusiness,preparer)).data!;
    expect(ordinary.signal).toBe('no_exit_signal');
    expect((await call(otherBusiness,preparer,'/prepare',{assessmentDigest:ordinary.assessmentDigest})).status).toBe(409);
    await client.query("update businesses set status='archived',updated_at=now() where id=$1",[otherBusiness]);
    const archived=(await call<Assessment>(otherBusiness,preparer)).data!;
    expect(archived).toMatchObject({signal:'archived_requires_verification',verifiedExit:false,processing:'blocked',continuityEnabled:false});
    expect((await call(otherBusiness,preparer,'/prepare',{assessmentDigest:ordinary.assessmentDigest})).status).toBe(409);
  });
});
