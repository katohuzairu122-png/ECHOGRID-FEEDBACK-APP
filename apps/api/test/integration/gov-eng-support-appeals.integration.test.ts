import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import { Client } from 'pg';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildDb } from '../../src/db/client';
import type { Database } from '../../src/db/client';
import { submitSupportTicket,advanceSupportTicket } from '../../src/support/support.service';
import { submitAppeal,ownAppeal,listIndependentAppeals,decideCustomerAppeal } from '../../src/support/support-appeals.service';
import type { AppealEnv } from '../../src/support/independent-review';
import { makeFixtures } from './helpers/tentaship-fixtures';
const url=process.env.DATABASE_URL;
const safe=url!==undefined&&['localhost','127.0.0.1'].includes(new URL(url).hostname)&&new URL(url).pathname==='/echogrid_test';
describe.skipIf(!safe)('GOV-ENG-FINAL-01 disposable appeal persistence',()=>{
 const schema='appeals_'+crypto.randomUUID().replaceAll('-','');
 let client:Client,db:Database,prior:string,reviewer:string,owner:string,customer:string,business:string;
 const grant=(id:string):AppealEnv=>({ENVIRONMENT:'development',GOV_ENG_SUPPORT_SYNTHETIC_ENABLED:'true',GOV_ENG_APPEALS_SYNTHETIC_ENABLED:'true',GOV_ENG_INDEPENDENT_REVIEW_GRANTS:JSON.stringify([{userId:id,permission:'support:independent-review',expiresAt:Math.floor(Date.now()/1000)+600,revoked:false}])});
 beforeAll(async()=>{
  client=new Client({connectionString:url});await client.connect();
  await client.query('CREATE SCHEMA '+schema);
  await client.query('SET search_path TO '+schema+', public');
  await client.query(readFileSync(resolve(__dirname,'../../../../docs/architecture/builds/TENTASHIP/GOV_ENG_13_APPEALS_DISPOSABLE_SCHEMA.sql'),'utf8'));
  db=buildDb(client);const f=makeFixtures(client);
  prior=(await f.user('appeal-prior')).id;reviewer=(await f.user('appeal-reviewer')).id;owner=(await f.user('appeal-owner',false)).id;
  customer=await f.customer();business=await f.business('appeal-business');
  const role=(await client.query("INSERT INTO roles(business_id,name,is_system) VALUES($1,'Owner',true) ON CONFLICT(business_id,name) DO UPDATE SET is_system=true RETURNING id",[business])).rows[0].id;
  await client.query('INSERT INTO user_business_roles(user_id,business_id,role_id) VALUES($1,$2,$3)',[owner,business,role]);
 });
 afterAll(async()=>{if(client){await client.query('SET search_path TO public').catch(()=>undefined);await client.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE').catch(()=>undefined);await client.end();}});
 async function resolveCase(actor:{kind:'customer'|'business';id:string},businessId?:string){
  const c=await submitSupportTicket(db,actor,{requestId:crypto.randomUUID(),category:'technical_issue',...(businessId?{businessId}:{})});
  await advanceSupportTicket(db,prior,c.id,'triaged',0);await advanceSupportTicket(db,prior,c.id,'resolved',1);return c.id;
 }
 it('allows only the reporter to submit and an eligible independent reviewer to decide',async()=>{
  const id=await resolveCase({kind:'customer',id:customer});
  const actor={kind:'customer' as const,id:customer};
  const appeal=await submitAppeal(db,actor,id,{reason:'decision_error'});
  expect((await submitAppeal(db,actor,id,{reason:'decision_error'})).id).toBe(appeal.id);
  await expect(submitAppeal(db,actor,id,{reason:'missing_evidence'})).rejects.toMatchObject({code:'SUPPORT_APPEAL_CONFLICT'});
  await expect(ownAppeal(db,{kind:'customer',id:crypto.randomUUID()},id)).rejects.toMatchObject({code:'NOT_FOUND'});
  expect(await listIndependentAppeals(db,grant(prior),prior)).not.toContainEqual(expect.objectContaining({caseId:id}));
  await expect(decideCustomerAppeal(db,grant(prior),prior,id,{outcome:'upheld',expectedRevision:0})).rejects.toMatchObject({code:'NOT_FOUND'});
  expect(await listIndependentAppeals(db,grant(reviewer),reviewer)).toContainEqual(expect.objectContaining({caseId:id}));
  await expect(client.query("UPDATE gov_eng_support_appeals SET status='upheld',revision=1,reviewed_by=$1,reviewed_at=now() WHERE case_id=$2",[prior,id])).rejects.toThrow();
  expect(await decideCustomerAppeal(db,grant(reviewer),reviewer,id,{outcome:'review_required',expectedRevision:0})).toMatchObject({status:'review_required',revision:1});
  await expect(decideCustomerAppeal(db,grant(reviewer),reviewer,id,{outcome:'upheld',expectedRevision:0})).rejects.toMatchObject({code:'SUPPORT_APPEAL_CONFLICT'});
 });
 it('binds a business appeal to the original reporter and current business-wide Owner grant',async()=>{
  const id=await resolveCase({kind:'business',id:owner},business);
  const actor={kind:'business' as const,id:owner,businessId:business};
  await expect(submitAppeal(db,{...actor,businessId:crypto.randomUUID()},id,{reason:'conflict_of_interest'})).rejects.toMatchObject({code:'NOT_FOUND'});
  expect(await submitAppeal(db,actor,id,{reason:'conflict_of_interest'})).toMatchObject({status:'submitted'});
  expect(await listIndependentAppeals(db,grant(owner),owner)).not.toContainEqual(expect.objectContaining({caseId:id}));
  expect(await decideCustomerAppeal(db,grant(reviewer),reviewer,id,{outcome:'upheld',expectedRevision:0})).toMatchObject({status:'upheld'});
  await client.query('UPDATE user_business_roles SET deleted_at=now() WHERE user_id=$1 AND business_id=$2',[owner,business]);
  await expect(ownAppeal(db,actor,id)).rejects.toMatchObject({code:'NOT_FOUND'});
 });
});
