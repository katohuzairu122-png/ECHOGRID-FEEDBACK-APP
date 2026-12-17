import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import { Client } from 'pg';
import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { buildDb, type Database } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { signAccessToken } from '../../src/auth/jwt';
import { errorHandler } from '../../src/lib/error-handler';
import type { Bindings } from '../../src/config/env';
import { CapabilityEnrollmentService, capabilityTermsDigest } from '../../src/partner-continuity/capability-enrollment.service';
import { partnerCapabilityRoutes, platformPartnerCapabilityRoutes } from '../../src/partner-continuity/capability-enrollment.routes';
import { partnerCapabilityTerms } from '../../src/db/schema';

const url=process.env.DATABASE_URL;
const runtime=process.env.APP_RUNTIME_DATABASE_URL??url;
const local=(v:string|undefined)=>!!v&&['localhost','127.0.0.1','[::1]'].includes(new URL(v).hostname);
const secret='pca-capability-fixture-only';
const app=new Hono<{Bindings:Bindings}>();
app.route('/api/v1/partner-continuity/capabilities',partnerCapabilityRoutes);
app.route('/api/v1/platform/partner-capabilities',platformPartnerCapabilityRoutes);
app.onError(errorHandler);

async function request(path:string,token:string,businessId?:string,body?:unknown,enabled=true){
  const tasks:Promise<unknown>[]=[];
  const headers=new Headers({Authorization:'Bearer '+token});
  if(businessId)headers.set('X-Business-Id',businessId);
  if(body!==undefined)headers.set('Content-Type','application/json');
  const env={HYPERDRIVE:{connectionString:runtime},JWT_ACCESS_SECRET:secret,...(enabled?{PCA_CAPABILITY_ENROLLMENT_ENABLED:'true'}:{})} as unknown as Bindings;
  const r=await app.request('/api/v1/'+path,{headers,method:body===undefined?'GET':'POST',...(body===undefined?{}:{body:JSON.stringify(body)})},env,
    {waitUntil:(p:Promise<unknown>)=>{tasks.push(p)},passThroughOnException:()=>{},props:{}});
  await Promise.all(tasks);
  const json=await r.json().catch(()=>null) as {data?:unknown}|null;
  return {status:r.status,data:json?.data,cache:r.headers.get('cache-control')};
}

describe.skipIf(!local(url)||!local(runtime))('PCA-03-FINAL capability lifecycle on disposable PostgreSQL',()=>{
  let client:Client,db:Database,svc:CapabilityEnrollmentService;
  let owner:string,ownerToken:string,admin:string,adminToken:string,businessId:string,otherBusiness:string,outsiderToken:string;
  const tag=randomUUID(),version='PCA-TEST-'+tag;
  const termsText='Synthetic capability participation terms. No financial rights.';
  let digest:string;
  beforeAll(async()=>{
    client=new Client({connectionString:url});await client.connect();
    db=buildDb(client);svc=new CapabilityEnrollmentService(db);
    const repos=createRepositories(db);
    const makeUser=async(name:string,isAdmin=false)=>{
      const u=await repos.users.create({email:'pca-cap-'+name+'-'+tag+'@example.test',fullName:name,passwordHash:'fixture',status:'active'});
      if(isAdmin)await client.query("update users set platform_role='admin' where id=$1",[u.id]);
      return {id:u.id,token:await signAccessToken(u.id,secret)};
    };
    const a=await makeUser('owner',true),b=await makeUser('reviewer',true),c=await makeUser('outsider');
    owner=a.id;ownerToken=a.token;admin=b.id;adminToken=b.token;outsiderToken=c.token;
    businessId=(await repos.businesses.create({name:'PCA capability '+tag,slug:'pca-cap-'+tag,createdBy:owner})).id;
    otherBusiness=(await repos.businesses.create({name:'Other capability '+tag,slug:'pca-cap-other-'+tag,createdBy:c.id})).id;
    const provision=new RoleProvisioningService(repos);
    const roles=await provision.seedDefaultRoles(businessId,owner),otherRoles=await provision.seedDefaultRoles(otherBusiness,c.id);
    await repos.userBusinessRoles.grant({businessId,userId:owner,roleId:roles.Owner,branchId:null,createdBy:owner});
    await repos.userBusinessRoles.grant({businessId:otherBusiness,userId:c.id,roleId:otherRoles.Owner,branchId:null,createdBy:c.id});
    for(const state of ['pending','under_review','verified']){
      await client.query('insert into business_verifications(business_id) values($1) on conflict do nothing',[businessId]);
      await client.query("update business_verifications set state=$2,version=version+1,verified_at=case when $2='verified' then now() end,expires_at=case when $2='verified' then now()+interval '30 days' end where business_id=$1",[businessId,state]);
    }
    digest=await capabilityTermsDigest(termsText);
    await db.insert(partnerCapabilityTerms).values({version,termsText,termsDigest:digest,authorizationDigest:'a'.repeat(64),effectiveAt:new Date(Date.now()-60000)});
  });
  afterAll(async()=>{await client?.end()});
  const root='partner-continuity/capabilities';
  it('keeps routes off by default and rejects foreign or unverified businesses and mismatched terms',async()=>{
    expect((await request(root+'/terms',ownerToken,businessId,undefined,false)).status).toBe(503);
    expect((await request(root+'/terms',outsiderToken,businessId)).status).toBe(403);
    expect(await svc.getTerms()).toMatchObject({version,termsDigest:digest,termsText});
    const input={businessId,actor:owner,capability:'settlement' as const,termsVersion:version,termsDigest:digest};
    await expect(svc.apply({...input,termsDigest:'b'.repeat(64)})).rejects.toMatchObject({code:'PCA_CAPABILITY_CONFLICT'});
    const r=await request(root+'/applications',outsiderToken,otherBusiness,{capability:'settlement',termsVersion:version,termsDigest:digest,accepted:true});
    expect(r.status).toBe(403);
  });
  it('requires separate approval for each capability and preserves independent withdrawal/suspension',async()=>{
    const input={businessId,actor:owner,capability:'settlement' as const,termsVersion:version,termsDigest:digest};
    const first=await svc.apply(input);
    expect(first.application.status).toBe('pending');
    expect(await svc.apply(input)).toMatchObject({replayed:true,application:{id:first.application.id}});
    const decisionPath='platform/partner-capabilities/business/'+businessId+'/applications/'+first.application.id+'/decision';
    expect((await request(decisionPath,ownerToken,undefined,{to:'active',reasonCode:'business_request'})).status).toBe(403);
    expect((await request(decisionPath,adminToken,undefined,{to:'active',reasonCode:'business_request'})).status).toBe(200);
    const acquisition=await svc.apply({...input,capability:'acquisition'});
    expect(await svc.ownStatus(businessId,owner)).toMatchObject({effectiveParticipation:{settlement:true,acquisition:false,continuity:false}});
    await svc.transition({businessId,applicationId:acquisition.application.id,actor:admin,to:'active',platform:true});
    expect(await svc.ownStatus(businessId,owner)).toMatchObject({effectiveParticipation:{settlement:true,acquisition:true,continuity:true},economicActivation:false,offerPublicationEnabled:false,customerContinuityEnabled:false});
    await svc.transition({businessId,applicationId:acquisition.application.id,actor:admin,to:'suspended',platform:true});
    await expect(svc.transition({businessId,applicationId:acquisition.application.id,actor:admin,to:'active',platform:true})).rejects.toMatchObject({code:'PCA_CAPABILITY_CONFLICT'});
    expect(await svc.ownStatus(businessId,owner)).toMatchObject({effectiveParticipation:{settlement:true,acquisition:false,continuity:false}});
    expect((await request(root+'/applications/'+acquisition.application.id+'/withdraw',ownerToken,businessId,{})).status).toBe(200);
    expect((await svc.apply({...input,capability:'acquisition'})).application.id).not.toBe(acquisition.application.id);
    await expect(client.query('update partner_capability_terms set terms_text=$2 where version=$1',[version,'changed'])).rejects.toThrow(/retirement/);
    const status=await request(root+'/status',ownerToken,businessId);
    expect(status.status).toBe(200);expect(status.cache).toBe('private, no-store');
    expect(JSON.stringify(status.data)).not.toMatch(/acceptedBy|updatedBy|authorizationDigest/);
  });
});
