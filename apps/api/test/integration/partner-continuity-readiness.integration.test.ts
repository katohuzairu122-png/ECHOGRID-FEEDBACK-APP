import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { signAccessToken } from '../../src/auth/jwt';
import { partnerContinuityRoutes } from '../../src/partner-continuity/partner-continuity.routes';

const url = process.env.DATABASE_URL;
const runtimeUrl = process.env.APP_RUNTIME_DATABASE_URL ?? url;
const local = (v: string | undefined) => !!v && ['localhost','127.0.0.1','[::1]'].includes(new URL(v).hostname);
const secret = 'pca-03-05-test-only';
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/partner-continuity', partnerContinuityRoutes);
app.onError(errorHandler);
async function call(token?: string, businessId?: string, branchId?: string, method = 'GET', path = '/readiness') {
  const tasks: Promise<unknown>[] = [];
  const headers = new Headers();
  if (token) headers.set('Authorization', 'Bearer '+token);
  if (businessId) headers.set('X-Business-Id', businessId);
  if (branchId) headers.set('X-Branch-Id', branchId);
  const env = { HYPERDRIVE: { connectionString: runtimeUrl }, JWT_ACCESS_SECRET: secret } as unknown as Bindings;
  const res = await app.request('/api/v1/partner-continuity'+path, {method,headers}, env,
    {waitUntil:(p:Promise<unknown>)=>{tasks.push(p)},passThroughOnException:()=>{},props:{}});
  await Promise.all(tasks);
  return {status:res.status,cache:res.headers.get('cache-control'),json:await res.json().catch(()=>null) as {data?:unknown}|null};
}

describe.skipIf(!local(url)||!local(runtimeUrl))('PCA-03 own-business readiness over real HTTP and disposable PostgreSQL',()=>{
  let client:Client;
  let owner:string, staff:string, outsider:string, businessId:string, otherBusiness:string, branchId:string;
  const tag=randomUUID();
  beforeAll(async()=>{
    client=new Client({connectionString:url});await client.connect();
    const repos=createRepositories(buildDb(client));
    const user=async(label:string)=>{
      const row=await repos.users.create({email:'pca-ready-'+label+'-'+tag+'@example.test',fullName:label,passwordHash:'fixture',status:'active'});
      return {id:row.id,token:await signAccessToken(row.id,secret)};
    };
    const a=await user('owner'), b=await user('staff'), c=await user('outsider');
    owner=a.token;staff=b.token;outsider=c.token;
    businessId=(await repos.businesses.create({name:'PCA readiness '+tag,slug:'pca-ready-'+tag,createdBy:a.id})).id;
    otherBusiness=(await repos.businesses.create({name:'Other '+tag,slug:'pca-other-'+tag,createdBy:c.id})).id;
    const provisioning=new RoleProvisioningService(repos);
    const roles=await provisioning.seedDefaultRoles(businessId,a.id);
    const otherRoles=await provisioning.seedDefaultRoles(otherBusiness,c.id);
    await repos.userBusinessRoles.grant({businessId,userId:a.id,roleId:roles.Owner,branchId:null,createdBy:a.id});
    await repos.userBusinessRoles.grant({businessId,userId:b.id,roleId:roles.Staff,branchId:null,createdBy:a.id});
    await repos.userBusinessRoles.grant({businessId:otherBusiness,userId:c.id,roleId:otherRoles.Owner,branchId:null,createdBy:c.id});
    branchId=(await repos.branches.create({businessId,name:'Main',slug:'pca-main-'+tag})).id;
  });
  afterAll(async()=>{await client?.end()});
  it('returns recorded absence, never an implicit V2 grant or a balance',async()=>{
    const r=await call(owner,businessId);
    expect(r.status).toBe(200);
    expect(r.cache).toBe('private, no-store');
    expect(r.json?.data).toMatchObject({businessId,legacyEnrollment:null,verificationCurrent:false,
      settlement:{liveEligibility:'not_evaluated'},acquisition:{state:'not_enabled'},continuity:{state:'not_enabled'}});
    expect(JSON.stringify(r.json)).not.toMatch(/acceptedByUserId|evidenceRefs|storageKey|balance|@example\.test/);
  });
  it('rejects unauthenticated, staff, foreign business and branch-scoped requests',async()=>{
    expect((await call()).status).toBe(401);
    expect((await call(staff,businessId)).status).toBe(403);
    expect((await call(outsider,businessId)).status).toBe(403);
    expect((await call(owner,businessId,branchId)).status).toBe(403);
    expect((await call(outsider,otherBusiness)).status).toBe(200);
  });
  it('exposes no enrollment, offer publication, or customer matching write or read',async()=>{
    expect((await call(owner,businessId,undefined,'POST','/readiness')).status).toBe(404);
    expect((await call(owner,businessId,undefined,'POST','/enroll')).status).toBe(404);
    expect((await call(owner,businessId,undefined,'POST','/offers')).status).toBe(404);
    expect((await call(owner,businessId,undefined,'GET','/matches')).status).toBe(404);
  });
});
