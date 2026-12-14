import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {Client} from 'pg';
import {Hono} from 'hono';
import type {Bindings} from '../../src/config/env';
import {errorHandler} from '../../src/lib/error-handler';
import {signAccessToken} from '../../src/auth/jwt';
import {signCustomerAccessToken} from '../../src/customer-auth/customer-jwt';
import {customerComplaintRoutes,staffComplaintRoutes,independentGovernanceRoutes} from '../../src/support/confidential.routes';
import {buildDb} from '../../src/db/client';
import type {Database} from '../../src/db/client';
import {makeFixtures} from './helpers/tentaship-fixtures';
import {reportComplaint,ownComplaints,ownComplaintHistory,reviewComplaints,assignComplaint,advanceComplaint} from '../../src/support/confidential.service';
import type {ConfidentialEnv} from '../../src/support/confidential-policy';
import {storeEvidence,readEvidence} from '../../src/support/confidential-evidence';
import {ownComplaintUpdates} from '../../src/support/confidential.service';
const url=process.env.DATABASE_URL;
const safe=url!==undefined&&['localhost','127.0.0.1'].includes(new URL(url).hostname)&&new URL(url).pathname==='/echogrid_test';
describe.skipIf(!safe)('GOV-OPS migrated confidential complaint workflow',()=>{
 let client:Client,db:Database,reporter:string,target:string,assigner:string,reviewer:string,alternate:string;
 let env:ConfidentialEnv;
 const app=new Hono<{Bindings:Bindings}>();
 app.route('/api/v1/customer-complaints',customerComplaintRoutes);
 app.route('/api/v1/staff-complaints',staffComplaintRoutes);
 app.route('/api/v1/independent-governance',independentGovernanceRoutes);
 app.onError(errorHandler);
 const staffSecret='gov-ops-synthetic-staff',customerSecret='gov-ops-synthetic-customer';
 async function http(method:string,path:string,token:string|null,body?:unknown,flags:Partial<Bindings>={}){
  const pending:Promise<unknown>[]=[];const headers=new Headers();if(token)headers.set('Authorization','Bearer '+token);if(body!==undefined)headers.set('Content-Type','application/json');
  const bindings={...env,...flags,HYPERDRIVE:{connectionString:url},JWT_ACCESS_SECRET:staffSecret,CUSTOMER_JWT_SECRET:customerSecret,CUSTOMER_API_RATE_LIMITER:{limit:async()=>({success:true})}} as unknown as Bindings;
  const res=await app.request('/api/v1'+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})},bindings,{waitUntil:(p:Promise<unknown>)=>{pending.push(p);},passThroughOnException:()=>{},props:{}});
  await Promise.all(pending);return {status:res.status,body:await res.json() as {data?:unknown;error?:{code:string}},cache:res.headers.get('cache-control')};
 }
 beforeAll(async()=>{client=new Client({connectionString:url});await client.connect();db=buildDb(client);const f=makeFixtures(client);reporter=await f.customer();target=(await f.user('conf-target')).id;assigner=(await f.user('conf-assign',false)).id;reviewer=(await f.user('conf-review',false)).id;alternate=(await f.user('conf-alternate',false)).id;env={ENVIRONMENT:'development',GOV_OPS_CONFIDENTIAL_ENABLED:'true',GOV_OPS_REVIEW_GRANTS:JSON.stringify([[assigner,'complaint:assign'],[reviewer,'complaint:review'],[alternate,'complaint:review'],[target,'complaint:review']].map(([userId,scope])=>({userId,scope,expiresAt:Math.floor(Date.now()/1000)+600,revoked:false})))};});
 afterAll(async()=>{await client?.end();});
 it('keeps confidential records reporter scoped, prevents conflicts and supports audited reassignment and findings',async()=>{
 const actor={kind:'customer' as const,id:reporter},input={requestId:crypto.randomUUID(),targetUserId:target,targetKind:'platform_admin' as const,reason:'abuse_of_authority' as const};
 const created=await reportComplaint(db,actor,input) as {id:string};const id=created.id;
 expect(await reportComplaint(db,actor,input)).toMatchObject({id});
 expect(await ownComplaints(db,actor)).toContainEqual(expect.objectContaining({id}));
 await expect(ownComplaintHistory(db,{kind:'customer',id:crypto.randomUUID()},id)).rejects.toMatchObject({code:'NOT_FOUND'});
 expect(await reviewComplaints(db,env,target)).not.toContainEqual(expect.objectContaining({id}));
 await expect(assignComplaint(db,env,assigner,{id,assignee:target,expectedRevision:0})).rejects.toMatchObject({code:'NOT_FOUND'});
 await expect(assignComplaint(db,env,reviewer,{id,assignee:alternate,expectedRevision:0})).rejects.toMatchObject({code:'NOT_FOUND'});
 expect(await assignComplaint(db,env,assigner,{id,assignee:reviewer,expectedRevision:0})).toMatchObject({status:'assigned',revision:1});
 expect(await advanceComplaint(db,env,reviewer,{id,next:'investigating',expectedRevision:1})).toMatchObject({revision:2});
 expect(await assignComplaint(db,env,assigner,{id,assignee:alternate,expectedRevision:2})).toMatchObject({revision:3});
 await expect(advanceComplaint(db,env,reviewer,{id,next:'investigating',expectedRevision:3})).rejects.toMatchObject({code:'NOT_FOUND'});
 expect(await advanceComplaint(db,env,alternate,{id,next:'investigating',expectedRevision:3})).toMatchObject({revision:4});
 expect(await advanceComplaint(db,env,alternate,{id,next:'resolved',expectedRevision:4,outcome:'further_review'})).toMatchObject({status:'resolved',revision:5,outcome:'further_review'});
 expect(await ownComplaintHistory(db,actor,id)).toHaveLength(6);
 await expect(client.query('DELETE FROM gov_eng_complaint_events WHERE complaint_id=$1',[id])).rejects.toThrow();
 await expect(client.query('UPDATE gov_eng_complaints SET revision=revision+1 WHERE id=$1',[id])).rejects.toThrow();
 });
 it('exercises independent signed HTTP transport without platform-admin privilege inheritance',async()=>{
 const ct=await signCustomerAccessToken(reporter,customerSecret),tt=await signAccessToken(target,staffSecret),at=await signAccessToken(assigner,staffSecret),rt=await signAccessToken(reviewer,staffSecret);
 const other=(await client.query("INSERT INTO customers(status) VALUES('active') RETURNING id")).rows[0].id as string;const ot=await signCustomerAccessToken(other,customerSecret);
 expect((await http('GET','/customer-complaints',null)).status).toBe(401);
 expect((await http('GET','/customer-complaints',tt)).status).toBe(401);
 expect((await http('GET','/independent-governance/complaints',ct)).status).toBe(401);
 expect((await http('GET','/independent-governance/complaints',tt,undefined,{GOV_OPS_REVIEW_GRANTS:'[]'})).status).toBe(404);
 expect((await http('GET','/customer-complaints',ct,undefined,{ENVIRONMENT:'production'})).status).toBe(404);
 const created=await http('POST','/customer-complaints',ct,{requestId:crypto.randomUUID(),targetUserId:target,targetKind:'platform_admin',reason:'other'});
 expect(created.status).toBe(201);expect(created.cache).toContain('no-store');
 const id=(created.body.data as {id:string}).id;
 expect((await http('GET','/customer-complaints/'+id+'/history',ot)).status).toBe(404);
 expect((await http('GET','/independent-governance/complaints',tt)).body.data).not.toContainEqual(expect.objectContaining({id}));
 expect((await http('POST','/independent-governance/assign',at,{id,assignee:reviewer,expectedRevision:0})).status).toBe(200);
 expect((await http('GET','/independent-governance/complaints',rt)).body.data).toContainEqual(expect.objectContaining({id,canReview:true}));
 expect((await http('POST','/independent-governance/advance',rt,{id,next:'investigating',expectedRevision:1})).status).toBe(200);
 expect((await http('POST','/independent-governance/advance',rt,{id,next:'resolved',expectedRevision:2,outcome:'not_substantiated'})).status).toBe(200);
 expect((await http('GET','/customer-complaints/'+id+'/history',ct)).body.data).toHaveLength(4);
 });
 it('stores immutable private text and refuses unrelated or previously assigned reviewers',async()=>{
 const actor={kind:'customer' as const,id:reporter};
 const input={requestId:crypto.randomUUID(),targetUserId:target,targetKind:'platform_admin' as const,reason:'other' as const};
 const {id}=await reportComplaint(db,actor,input) as {id:string};
 const objects=new Map<string,{bytes:Uint8Array;customMetadata?:Record<string,string>}>();
 let failAudit=false;
 const bucket={
  put:async(key:string,value:Uint8Array,options?:{customMetadata?:Record<string,string>})=>{
   if(failAudit&&key.startsWith('governance-audit/'))throw Error('audit unavailable');
   if(objects.has(key))return null;
   objects.set(key,{bytes:value.slice(),...(options?.customMetadata?{customMetadata:options.customMetadata}:{})});return {key};
  },
  get:async(key:string)=>{const o=objects.get(key);return o?{size:o.bytes.length,customMetadata:o.customMetadata,arrayBuffer:async()=>o.bytes.slice().buffer}:null;}
 };
 const bindings={...env,GOV_OPS_TEXT_EVIDENCE_ENABLED:'true',GOV_OPS_TEXT_EVIDENCE_BUCKET:bucket,GOV_OPS_EVIDENCE_AUDIT_KEY:'synthetic-private-evidence-key-32-characters'} as unknown as Bindings;
 const req=()=>new Request('https://test.invalid',{method:'POST',headers:{'content-type':'text/plain'},body:'synthetic evidence'});
 await expect(storeEvidence(db,bindings,{kind:'customer',id:crypto.randomUUID()},id,req())).rejects.toMatchObject({code:'NOT_FOUND'});
 expect(await storeEvidence(db,bindings,actor,id,req())).toMatchObject({size:18,contentType:'text/plain'});
 await expect(storeEvidence(db,bindings,actor,id,req())).rejects.toMatchObject({code:'EVIDENCE_EXISTS'});
 expect(await readEvidence(db,bindings,actor,id)).toMatchObject({text:'synthetic evidence'});
 await expect(readEvidence(db,bindings,{kind:'reviewer',id:reviewer},id)).rejects.toMatchObject({code:'NOT_FOUND'});
 await assignComplaint(db,env,assigner,{id,assignee:reviewer,expectedRevision:0});
 expect(await readEvidence(db,bindings,{kind:'reviewer',id:reviewer},id)).toMatchObject({text:'synthetic evidence'});
 await assignComplaint(db,env,assigner,{id,assignee:alternate,expectedRevision:1});
 await expect(readEvidence(db,bindings,{kind:'reviewer',id:reviewer},id)).rejects.toMatchObject({code:'NOT_FOUND'});
 expect(await readEvidence(db,bindings,{kind:'reviewer',id:alternate},id)).toMatchObject({text:'synthetic evidence'});
 failAudit=true;
 await expect(readEvidence(db,bindings,actor,id)).rejects.toMatchObject({code:'EVIDENCE_UNAVAILABLE'});
 failAudit=false;
 expect(await ownComplaintUpdates(db,actor)).toContainEqual(expect.objectContaining({complaintId:id,action:'reassigned'}));
 expect(await ownComplaintUpdates(db,{kind:'customer',id:crypto.randomUUID()})).toHaveLength(0);
 const auditEvents=[...objects].filter(([k])=>k.startsWith('governance-audit/')).map(([,v])=>new TextDecoder().decode(v.bytes));
 expect(auditEvents.length).toBeGreaterThan(0);
 for(const event of auditEvents){expect(event).not.toContain('synthetic evidence');expect(event).not.toContain(reporter);expect(event).not.toContain(reviewer);}
 });
 it('rejects unpaired raw insert at commit through deferred event guard',async()=>{
 await expect(client.query("INSERT INTO gov_eng_complaints(reporter_kind,reporter_id,request_id,target_user_id,target_kind,reason) VALUES('customer',$1,$2,$3,'platform_admin','other')",[reporter,crypto.randomUUID(),target])).rejects.toThrow('complaint event required');
 });
});
