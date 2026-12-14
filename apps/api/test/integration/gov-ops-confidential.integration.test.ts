import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {Client} from 'pg';
import {buildDb} from '../../src/db/client';
import type {Database} from '../../src/db/client';
import {makeFixtures} from './helpers/tentaship-fixtures';
import {reportComplaint,ownComplaints,ownComplaintHistory,reviewComplaints,assignComplaint,advanceComplaint} from '../../src/support/confidential.service';
import type {ConfidentialEnv} from '../../src/support/confidential-policy';
const url=process.env.DATABASE_URL;
const safe=url!==undefined&&['localhost','127.0.0.1'].includes(new URL(url).hostname)&&new URL(url).pathname==='/echogrid_test';
describe.skipIf(!safe)('GOV-OPS migrated confidential complaint workflow',()=>{
 let client:Client,db:Database,reporter:string,target:string,assigner:string,reviewer:string,alternate:string;
 let env:ConfidentialEnv;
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
 it('rejects unpaired raw insert at commit through deferred event guard',async()=>{
 await expect(client.query("INSERT INTO gov_eng_complaints(reporter_kind,reporter_id,request_id,target_user_id,target_kind,reason) VALUES('customer',$1,$2,$3,'platform_admin','other')",[reporter,crypto.randomUUID(),target])).rejects.toThrow('complaint event required');
 });
});
