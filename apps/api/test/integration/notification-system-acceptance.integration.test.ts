import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import worker, { listRegisteredRoutes } from '../../src/index';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { signAccessToken, signCashierAccessToken } from '../../src/auth/jwt';
import { signCustomerAccessToken } from '../../src/customer-auth/customer-jwt';
import { BusinessVerificationService } from '../../src/business-verification/business-verification.service';
import type { DocumentType } from '../../src/business-verification/verification-lifecycle';
import { QrCodeService } from '../../src/qr/qr-code.service';
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';

/** Combined release acceptance: actual mounted API, real committed facts, disposable database.
 * The dedicated workflow opts in only with its own loopback database. No external providers.
 * Never substitute mocked notification responses for this suite. */
const enabled=process.env.NOTIFY_01F_ACCEPTANCE==='1';
const databaseUrl=process.env.DATABASE_URL;
const runtimeUrl=process.env.APP_RUNTIME_DATABASE_URL??databaseUrl;
if(enabled) {
  for(const url of [databaseUrl,runtimeUrl]) {
    if(!url||!['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname)
      ||new URL(url).pathname!=='/echogrid_notify_acceptance') throw new Error('NOTIFY-01F requires its named disposable loopback database.');
  }
}
const SECRET='notify-01f-test-access';
const CUSTOMER_SECRET='notify-01f-test-customer';
const QR_SECRET='notify-01f-test-qr';
const tag=randomUUID();
const allow={limit:async()=>({success:true})};

type Notice={kind:string;sourceId:string;businessId:string;read:boolean};
type Inbox={items:Notice[];unread:number;preferences:{kind:string;enabled:boolean}[]};
type Gift={points:number;replayed:boolean};
type Reward={kind:string;businessId:string;points:number;read:boolean};

async function call<T=unknown>(method:string,path:string,token?:string,businessId?:string,body?:unknown){
  const headers=new Headers();
  if(token)headers.set('authorization','Bearer '+token);
  if(businessId)headers.set('x-business-id',businessId);
  if(body!==undefined)headers.set('content-type','application/json');
  const tasks:Promise<unknown>[]=[];
  const env={
    ENVIRONMENT:'development', HYPERDRIVE:{connectionString:runtimeUrl},JWT_ACCESS_SECRET:SECRET,
    CUSTOMER_JWT_SECRET:CUSTOMER_SECRET,QR_TOKEN_SECRET:QR_SECRET,
    API_RATE_LIMITER:allow,AUTH_RATE_LIMITER:allow,CUSTOMER_API_RATE_LIMITER:allow,PUBLIC_RATE_LIMITER:allow,LOOKUP_RATE_LIMITER:allow,
    JOBS:{send:async()=>{},sendBatch:async()=>{}},
  } as unknown as Bindings;
  const res=await worker.fetch(new Request('https://api.test/api/v1'+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}),env,
    {waitUntil:(p:Promise<unknown>)=>{tasks.push(p)},passThroughOnException:()=>{},props:{}} as never);
  await Promise.all(tasks);
  const json=await res.json().catch(()=>({})) as {data?:T;error?:{code:string}};
  return {status:res.status,data:json.data,error:json.error,cache:res.headers.get('cache-control')};
}
function ok<T>(r:{status:number;data:T | undefined;error:{code:string} | undefined},status=200):T{
  expect(r.status,JSON.stringify(r.error)).toBe(status);
  if (r.data === undefined) throw new Error('Expected a successful response with data.');
  return r.data;
}
const platform='/platform/operational-inbox';
const business='/operational-inbox';
describe.skipIf(!enabled)('NOTIFY-01F combined mounted API acceptance',()=>{
  let client:Client;let db:ReturnType<typeof buildDb>;
  let repos:ReturnType<typeof createRepositories>;
  let ownerId:string,owner:string,admin:string,secondAdmin:string,customerId:string,customer:string,outsider:string,staff:string;
  let biz:string,foreignBiz:string,branch:string,event:string,submission:string;
  beforeAll(async()=>{
    // Fail, not skip, when either implementation is absent from the exact candidate.
    const registered=listRegisteredRoutes();
    for(const [method,path] of [['GET','/api/v1/platform/operational-inbox'],['GET','/api/v1/operational-inbox'],['POST','/api/v1/notifications/member-enrollments/:eventId/welcome-gift']]){
      expect(registered.some(r=>r.method===method&&(r.path===path||r.path===path+'/')),method+' '+path).toBe(true);
    }
    client=new Client({connectionString:databaseUrl});await client.connect();db=buildDb(client);repos=createRepositories(db);
    const mkUser=async(label:string,role?:'admin')=>{
      const u=await repos.users.create({email:`notify-${label}-${tag}@example.test`,fullName:label,passwordHash:'fixture-only',status:'active',emailVerifiedAt:new Date()});
      if(role)await client.query('update users set platform_role=$2 where id=$1',[u.id,role]);
      return {id:u.id,token:await signAccessToken(u.id,SECRET)};
    };
    const o=await mkUser('owner');ownerId=o.id;owner=o.token;
    admin=(await mkUser('admin','admin')).token;secondAdmin=(await mkUser('admin2','admin')).token;
    outsider=(await mkUser('outsider')).token;
    const u=await mkUser('staff');staff=u.token;
    const c=await repos.customers.create({phone:`+1558${Math.floor(Math.random()*9000000+1000000)}`,fullName:'Synthetic welcome member'});
    customerId=c.id;customer=await signCustomerAccessToken(c.id,CUSTOMER_SECRET);
    const created=ok(await call<{businessId:string;replayed:boolean}>('POST','/businesses',owner,undefined,{name:'NOTIFY acceptance '+tag}),201);
    biz=created.businessId;
    expect(created.replayed).toBe(false);
    expect(ok(await call<{businessId:string;replayed:boolean}>('POST','/businesses',owner,undefined,{name:'NOTIFY acceptance '+tag}),201)).toMatchObject({businessId:biz,replayed:true});
    foreignBiz=ok(await call<{businessId:string}>('POST','/businesses',outsider,undefined,{name:'Foreign acceptance '+tag}),201).businessId;
    const staffRole=(await repos.roles.listByBusiness(biz)).find(r=>r.name==='Staff')!;
    await repos.userBusinessRoles.grant({userId:u.id,businessId:biz,roleId:staffRole.id,branchId:null,createdBy:ownerId});
    branch=(await repos.branches.create({businessId:biz,name:'Test branch',slug:'test-branch'})).id;
    const programs=new LoyaltyProgramService(db);
    const draft=await programs.createDraft(biz,ownerId,{type:'LP-02',config:{pointsPerPurchase:10,minimumPurchaseAmount:'5.00'}});
    await programs.validate(biz,ownerId,draft.id);await programs.activate(biz,ownerId,draft.id);
  });
  afterAll(async()=>{await client?.end()});
  it('registration replay produces one committed admin notice, not a customer signup notice',async()=>{
    const r=await call<Inbox>('GET',platform+'?limit=50',admin);
    expect(r.cache).toBe('private, no-store');
    const notices=ok(r).items.filter(x=>x.businessId===biz);
    expect(notices).toMatchObject([{kind:'business_registered',sourceId:biz,read:false}]);
    expect((await call('GET',platform,owner)).status).toBe(403);
  });
  it('submits verification through its real route and retains independent administrator read states',async()=>{
    // Synthetic evidence metadata is prepared through the service on the disposable database.
    // This does NOT test uploads, object storage, or actual identity evidence.
    const service=new BusinessVerificationService(db);
    const evidenceIds:string[]=[];
    const types:DocumentType[]=['registration_certificate','operating_location_proof','representative_authorisation'];
    for(const [i,documentType] of types.entries())evidenceIds.push((await service.registerEvidence({
      businessId:biz,createdBy:ownerId,documentType,countryCode:'GB',storageKey:`verification/${biz}/${randomUUID()}`,contentType:'application/pdf',byteSize:5000,sha256:(i+1).toString(16).padStart(64,'0'),ready:true,
    })).id);
    const v=ok(await call<{eventId:string;state:string}>('POST','/business-verification/submit',owner,biz,{entityType:'registered_company',countryCode:'GB',evidenceIds}));
    submission=v.eventId;expect(v.state).toBe('pending');
    const queue=ok(await call<{businessId:string}[]>('GET','/platform/business-verifications/queue',admin));
    expect(queue.some(x=>x.businessId===biz)).toBe(true);
    const all=ok(await call<Inbox>('GET',platform+'?limit=50',admin));
    expect(all.items).toContainEqual(expect.objectContaining({kind:'verification_submitted',sourceId:submission,businessId:biz,read:false}));
    expect(JSON.stringify(all)).not.toMatch(/evidenceRefs|storageKey|representative_authorisation/);
    const mark={kind:'verification_submitted',sourceId:submission,read:true};
    ok(await call('PATCH',platform+'/read',admin,undefined,mark));
    ok(await call('PATCH',platform+'/read',admin,undefined,mark));
    expect(ok(await call<Inbox>('GET',platform+'?limit=50',admin)).items.find(x=>x.sourceId===submission)?.read).toBe(true);
    expect(ok(await call<Inbox>('GET',platform+'?limit=50',secondAdmin)).items.find(x=>x.sourceId===submission)?.read).toBe(false);
    expect(ok(await call<{businessId:string}[]>('GET','/platform/business-verifications/queue',admin)).some(x=>x.businessId===biz)).toBe(true);
  });
  it('customer QR join and retry yield exactly one owner notice and no automatic gift or message',async()=>{
    const qr=new QrCodeService(repos,{QR_TOKEN_SECRET:QR_SECRET,QR_TOKEN_SECRET_PREVIOUS:undefined});
    const qrToken=(await qr.getOrCreateActiveForBranch(branch,biz,ownerId)).token;
    const body={qrToken,consentAccepted:true,consentVersion:'v1'};
    ok(await call('POST','/customer-memberships/join',customer,undefined,body),201);
    ok(await call('POST','/customer-memberships/join',customer,undefined,body),201);
    const r=ok(await call<Inbox>('GET',business,owner,biz));
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({kind:'member_joined',businessId:biz,read:false});
    event=r.items[0]!.sourceId;expect(r.unread).toBe(1);
    expect((await repos.loyaltyAccounts.findByCustomerAndBusiness(customerId,biz))?.points).toBe(0);
    expect(await repos.conversations.findByCustomerAndBusiness(customerId,biz)).toBeUndefined();
    expect((await call('GET',business,outsider,biz)).status).toBe(403);
    expect((await call('GET',business,staff,biz)).status).toBe(403);
    expect(ok(await call<Inbox>('GET',business,outsider,foreignBiz)).items).toEqual([]);
  });
  it('welcome conversation is explicit, tenant-bound and visible to the correct customer',async()=>{
    expect((await call('POST','/messaging/conversations',outsider,foreignBiz,{customerId})).status).toBe(404);
    const thread=ok(await call<{id:string}>('POST','/messaging/conversations',owner,biz,{customerId}),201);
    expect(ok(await call<{id:string}>('POST','/messaging/conversations',owner,biz,{customerId}),201).id).toBe(thread.id);
    expect(ok(await call<unknown[]>('GET','/messaging/conversations/'+thread.id+'/messages',owner,biz))).toEqual([]);
    ok(await call('POST','/messaging/conversations/'+thread.id+'/messages',owner,biz,{body:'Welcome to our test programme.'}),201);
    const messages=ok(await call<{body:string}[]>('GET','/messaging/me/conversations/'+biz+'/messages',customer));
    expect(messages).toMatchObject([{body:'Welcome to our test programme.'}]);
  });
  it('welcome gift denies invalid actors and concurrent retries credit the ledger and notify only once',async()=>{
    const path='/notifications/member-enrollments/'+event+'/welcome-gift';
    const body={points:17,confirm:true};
    expect((await call('POST',path,staff,biz,body)).status).toBe(403);
    expect((await call('POST',path,outsider,biz,body)).status).toBe(403);
    const cashier=await signCashierAccessToken(ownerId,SECRET,{sessionId:randomUUID(),businessId:biz,branchId:branch});
    expect((await call('POST',path,cashier,biz,body)).status).toBe(403);
    expect([400,422]).toContain((await call('POST',path,owner,biz,{points:17,confirm:false})).status);
    expect((await repos.loyaltyAccounts.findByCustomerAndBusiness(customerId,biz))?.points).toBe(0);
    const grants=await Promise.all([call<Gift>('POST',path,owner,biz,body),call<Gift>('POST',path,owner,biz,body)]);
    const receipts=grants.map(r=>ok(r));
    expect(receipts.map(x=>x.replayed).sort()).toEqual([false,true]);
    expect((await call('POST',path,owner,biz,{points:18,confirm:true})).status).toBe(409);
    const account=await repos.loyaltyAccounts.findByCustomerAndBusiness(customerId,biz);
    expect(account).toMatchObject({points:17,visitCount:0});
    expect(await repos.loyaltyTransactions.listForAccount(account!.id)).toMatchObject([{type:'adjustment',points:17,notes:'Welcome gift'}]);
    const reward=ok(await call<{items:Reward[]}>('GET','/loyalty/me/notifications',customer));
    expect(reward.items.filter(x=>x.kind==='points_received')).toMatchObject([{businessId:biz,points:17,read:false}]);
  });
  it('personal unread state survives fresh sessions, preferences isolate, leave revokes notice and messaging',async()=>{
    ok(await call('PATCH',business+'/read',owner,biz,{kind:'member_joined',sourceId:event,read:true}));
    const renewed=await signAccessToken(ownerId,SECRET);
    expect(ok(await call<{unread:number}>('GET',business+'/unread-count',renewed,biz)).unread).toBe(0);
    ok(await call('PATCH',business+'/read',renewed,biz,{kind:'member_joined',sourceId:event,read:false}));
    ok(await call('PATCH',business+'/preferences',renewed,biz,{kind:'member_joined',enabled:false}));
    expect(ok(await call<Inbox>('GET',business,renewed,biz)).items).toEqual([]);
    ok(await call('PATCH',business+'/preferences',renewed,biz,{kind:'member_joined',enabled:true}));
    expect(ok(await call<{unread:number}>('GET',business+'/unread-count',renewed,biz)).unread).toBe(1);
    const leave=await call('POST','/customer-memberships/'+biz+'/leave',customer);
    expect([200,204]).toContain(leave.status);
    expect(ok(await call<Inbox>('GET',business,renewed,biz)).items).toEqual([]);
    expect((await call('POST','/messaging/conversations',renewed,biz,{customerId})).status).toBe(403);
    expect([404,409]).toContain((await call('POST','/notifications/member-enrollments/'+event+'/welcome-gift',renewed,biz,{points:17,confirm:true})).status);
  });
});
