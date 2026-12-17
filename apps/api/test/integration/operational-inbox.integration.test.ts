import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { auditTrail } from '../../src/middleware/audit';
import { cashierScopeGuard } from '../../src/middleware/cashier-scope';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { signAccessToken } from '../../src/auth/jwt';
import { CustomerMembershipService } from '../../src/customer-relationships/customer-membership.service';
import { BusinessVerificationService } from '../../src/business-verification/business-verification.service';
import { platformOperationalInboxRoutes, businessOperationalInboxRoutes } from '../../src/notifications/operational-inbox.routes';
import type { DocumentType } from '../../src/business-verification/verification-lifecycle';

const databaseUrl=process.env.DATABASE_URL;
const runtimeUrl=process.env.APP_RUNTIME_DATABASE_URL??databaseUrl;
for(const url of [databaseUrl,runtimeUrl]) if(url&&!['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname)) throw new Error('Operational inbox tests require disposable loopback PostgreSQL.');
const secret='operational-inbox-test-secret';
const app=new Hono<{Bindings:Bindings}>();
app.use('/api/v1/*',auditTrail,cashierScopeGuard);
app.route('/api/v1/platform/operational-inbox',platformOperationalInboxRoutes);
app.route('/api/v1/operational-inbox',businessOperationalInboxRoutes);
app.onError(errorHandler);
type Item={kind:string;sourceId:string;businessId:string;accountId:string|null;name:string|null;read:boolean};
type Data={items:Item[];unread:number;preferences:{kind:string;enabled:boolean}[];read?:boolean;enabled?:boolean};
async function call(scope:'platform'|'business',token?:string,businessId?:string,path='',method='GET',body?:unknown){
  const headers=new Headers();
  if(token)headers.set('Authorization','Bearer '+token);
  if(businessId)headers.set('X-Business-Id',businessId);
  if(body!==undefined)headers.set('Content-Type','application/json');
  const pending:Promise<unknown>[]=[];
  const env={HYPERDRIVE:{connectionString:runtimeUrl},JWT_ACCESS_SECRET:secret,API_RATE_LIMITER:{limit:async()=>({success:true})}} as unknown as Bindings;
  const res=await app.request('/api/v1/'+(scope==='platform'?'platform/':'')+'operational-inbox'+path,
    {method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})},env,
    {waitUntil:(p:Promise<unknown>)=>{pending.push(p)},passThroughOnException:()=>{},props:{}});
  await Promise.all(pending);
  const text=await res.text();
  const json=(text?JSON.parse(text):{}) as {data?:Data;error?:{code:string}};
  return {status:res.status,cache:res.headers.get('cache-control'),text,data:json.data,error:json.error};
}
describe.skipIf(!databaseUrl)('NOTIFY-01E operational inbox (real HTTP and PostgreSQL)',()=>{
  let client:Client;let db:ReturnType<typeof buildDb>;let membership:CustomerMembershipService;
  let ownerId:string,ownerToken:string,owner2Token:string,managerToken:string,outsiderToken:string,admin1Token:string,admin2Token:string,billingToken:string;
  let bizA:string,bizB:string,eventA:string,eventB:string,customerA:string,accountA:string,submissionId:string,branchA:string;
  const tag=randomUUID();
  const mark=(kind:string,sourceId:string,read:boolean)=>({kind,sourceId,read});
  beforeAll(async()=>{
    client=new Client({connectionString:databaseUrl});await client.connect();db=buildDb(client);
    const repos=createRepositories(db);
    const user=async(label:string,role?:string)=>{
      const u=await repos.users.create({email:`inbox-${label}-${tag}@example.test`,fullName:label,passwordHash:'fixture',status:'active',emailVerifiedAt:new Date()});
      if(role)await client.query('update users set platform_role=$2 where id=$1',[u.id,role]);
      return {id:u.id,token:await signAccessToken(u.id,secret)};
    };
    const owner=await user('owner'),owner2=await user('owner2'),manager=await user('manager'),outsider=await user('outsider');
    ownerId=owner.id;ownerToken=owner.token;owner2Token=owner2.token;managerToken=manager.token;outsiderToken=outsider.token;
    admin1Token=(await user('admin1','admin')).token;admin2Token=(await user('admin2','admin')).token;billingToken=(await user('billing','billing')).token;
    bizA=(await repos.businesses.create({name:'Inbox Alpha '+tag,slug:'inbox-a-'+tag,createdBy:ownerId})).id;
    bizB=(await repos.businesses.create({name:'Inbox Beta '+tag,slug:'inbox-b-'+tag,createdBy:outsider.id})).id;
    const provisioning=new RoleProvisioningService(repos);
    const rolesA=await provisioning.seedDefaultRoles(bizA,ownerId);
    const rolesB=await provisioning.seedDefaultRoles(bizB,outsider.id);
    await repos.userBusinessRoles.grant({businessId:bizA,userId:ownerId,roleId:rolesA.Owner,branchId:null,createdBy:ownerId});
    await repos.userBusinessRoles.grant({businessId:bizA,userId:owner2.id,roleId:rolesA.Owner,branchId:null,createdBy:ownerId});
    await repos.userBusinessRoles.grant({businessId:bizA,userId:manager.id,roleId:rolesA.Manager,branchId:null,createdBy:ownerId});
    await repos.userBusinessRoles.grant({businessId:bizB,userId:outsider.id,roleId:rolesB.Owner,branchId:null,createdBy:outsider.id});
    membership=new CustomerMembershipService(db);
    const join=async(businessId:string,label:string)=>{
      const branch=await repos.branches.create({businessId,name:'Main',slug:'inbox-main-'+tag});
      const customer=await repos.customers.create({fullName:label,phone:`+1558${Math.floor(Math.random()*9000000+1000000)}`,email:`private-${label}-${tag}@example.test`});
      const reference='inbox-qr-'+randomUUID();
      const joined=await membership.join({customerId:customer.id,businessId,onboardingSource:'business_qr',onboardingReference:reference,consentVersion:'v1',attribution:{source:'business_qr',branchId:branch.id,reference}});
      const row=(await client.query('select id from customer_onboarding_events where membership_id=$1',[joined.membership.id])).rows[0]!;
      return {eventId:row.id as string,customerId:customer.id,accountId:joined.loyaltyAccount.id,branchId:branch.id};
    };
    const a=await join(bizA,'Alpha Member');eventA=a.eventId;customerA=a.customerId;accountA=a.accountId;branchA=a.branchId;
    eventB=(await join(bizB,'Beta Member')).eventId;
    const verifier=new BusinessVerificationService(db);
    const evidenceIds:string[]=[];
    const docTypes:DocumentType[]=['registration_certificate','operating_location_proof','representative_authorisation'];
    for(const [i,documentType] of docTypes.entries())evidenceIds.push((await verifier.registerEvidence({businessId:bizA,createdBy:ownerId,documentType,countryCode:'GB',storageKey:`verification/${bizA}/${randomUUID()}`,contentType:'application/pdf',byteSize:5000,sha256:(i+1).toString(16).padStart(64,'0'),ready:true})).id);
    submissionId=(await verifier.submit(bizA,{userId:ownerId},{entityType:'registered_company',countryCode:'GB',evidenceIds})).eventId;
  });
  afterAll(async()=>{await client?.end()});
  it('requires live administrator or business-wide Owner authority',async()=>{
    expect((await call('platform')).status).toBe(401);
    expect((await call('platform',billingToken)).status).toBe(403);
    expect((await call('platform',ownerToken)).status).toBe(403);
    expect((await call('business',managerToken,bizA)).status).toBe(403);
    expect((await call('business',outsiderToken,bizA)).status).toBe(403);
    expect((await call('business',ownerToken,bizA)).status).toBe(200);
    expect((await call('platform',admin1Token)).status).toBe(200);
  });
  it('derives registration and actual verification request without exposing evidence or identity details',async()=>{
    const r=await call('platform',admin1Token,undefined,'?limit=50');
    expect(r.status).toBe(200);expect(r.cache).toBe('private, no-store');
    expect(r.data?.items).toEqual(expect.arrayContaining([
      expect.objectContaining({kind:'business_registered',sourceId:bizA,businessId:bizA,read:false}),
      expect.objectContaining({kind:'verification_submitted',sourceId:submissionId,businessId:bizA,read:false})
    ]));
    expect(r.text).not.toMatch(/evidenceRefs|storageKey|private-|@example\.test/);
    expect((await call('platform',admin1Token,undefined,'/read','PATCH',mark('verification_submitted',submissionId,true))).status).toBe(200);
    const a=await call('platform',admin1Token,undefined,'?limit=50');
    const b=await call('platform',admin2Token,undefined,'?limit=50');
    expect(a.data?.items.find(x=>x.sourceId===submissionId)?.read).toBe(true);
    expect(b.data?.items.find(x=>x.sourceId===submissionId)?.read).toBe(false);
    expect((await call('platform',admin1Token,undefined,'/read','PATCH',mark('member_joined',eventA,true))).status).toBe(404);
  });
  it('isolates business notices and persists individual read/unread and preference state',async()=>{
    const a=await call('business',ownerToken,bizA);
    expect(a.data?.items).toEqual([expect.objectContaining({kind:'member_joined',sourceId:eventA,businessId:bizA,accountId:accountA,name:'Alpha Member',read:false})]);
    expect(a.data?.unread).toBe(1);expect(a.text).not.toMatch(/Beta Member|private-|@example\.test|phone/);
    expect((await call('business',ownerToken,bizA,'/read','PATCH',mark('member_joined',eventB,true))).status).toBe(404);
    expect((await call('business',ownerToken,bizA,'/read','PATCH',mark('member_joined',eventA,true))).status).toBe(200);
    expect((await call('business',ownerToken,bizA,'/read','PATCH',mark('member_joined',eventA,true))).status).toBe(200);
    expect((await call('business',ownerToken,bizA,'/unread-count')).data?.unread).toBe(0);
    expect((await call('business',owner2Token,bizA,'/unread-count')).data?.unread).toBe(1);
    expect((await call('business',ownerToken,bizA,'?unread=true')).data?.items).toEqual([]);
    expect((await call('business',ownerToken,bizA,'/read','PATCH',mark('member_joined',eventA,false))).status).toBe(200);
    expect((await call('business',ownerToken,bizA,'/unread-count')).data?.unread).toBe(1);
    expect((await call('business',ownerToken,bizA,'/preferences','PATCH',{kind:'member_joined',enabled:false})).status).toBe(200);
    const muted=await call('business',ownerToken,bizA);
    expect(muted.data?.items).toEqual([]);expect(muted.data?.unread).toBe(0);
    expect(muted.data?.preferences).toEqual([{kind:'member_joined',enabled:false}]);
    expect((await call('business',owner2Token,bizA)).data?.unread).toBe(1);
    expect((await call('business',ownerToken,bizA,'/preferences','PATCH',{kind:'member_joined',enabled:true})).status).toBe(200);
    expect((await call('business',ownerToken,bizA)).data?.unread).toBe(1);
    expect((await call('business',ownerToken,bizA,'/preferences','PATCH',{kind:'verification_submitted',enabled:false})).status).toBe(404);
    expect((await call('business',ownerToken,bizA,'?limit=0')).status).toBe(400);
    expect((await call('business',ownerToken,bizA,'?userId='+ownerId)).status).toBe(400);
    const receipts=await client.query('select count(*)::int as n from operational_inbox_reads where user_id=$1 and scope_key=$2 and source_id=$3',[ownerId,bizA,eventA]);
    expect(receipts.rows[0]!.n).toBe(1);
  });
  it('retains original first-join state, hides departed members and refuses a read of their notice',async()=>{
    await membership.leave(customerA,bizA);
    expect((await call('business',ownerToken,bizA)).data?.items).toEqual([]);
    expect((await call('business',ownerToken,bizA,'/read','PATCH',mark('member_joined',eventA,true))).status).toBe(404);
    const reference='inbox-qr-'+randomUUID();
    await membership.join({customerId:customerA,businessId:bizA,onboardingSource:'business_qr',onboardingReference:reference,consentVersion:'v1',attribution:{source:'business_qr',branchId:branchA,reference}});
    const r=await call('business',ownerToken,bizA);
    expect(r.data?.items.map(x=>x.sourceId)).toEqual([eventA]); // rejoin is never another first-join notification
  });
});
