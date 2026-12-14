/** Synthetic local-only browser acceptance. Mounts the actual governance routers
 * and authentication middleware; no production index changes or external provider calls.
 * The credential fixture is never packaged in the deployed application. */
import {createServer} from 'node:http';
import {randomBytes,randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {Hono} from 'hono';
import {signAccessToken} from '../src/auth/jwt';
import {signCustomerAccessToken} from '../src/customer-auth/customer-jwt';
import {errorHandler} from '../src/lib/error-handler';
import {customerComplaintRoutes,staffComplaintRoutes,independentGovernanceRoutes} from '../src/support/confidential.routes';
import {customerSupportRoutes,businessSupportRoutes,platformSupportRoutes} from '../src/support/support.routes';
import type {Bindings} from '../src/config/env';
const url=process.env.DATABASE_URL??'';
const proof=process.env.GOV_OPS_BROWSER_FIXTURE_KEY;
const database=new URL(url||'postgresql://localhost/invalid');
if(process.env.CI!=='true'||process.env.GOV_OPS_BROWSER_TEST_ONLY!=='true'||database.protocol!=='postgresql:'||!['localhost','127.0.0.1'].includes(database.hostname)||database.pathname!=='/echogrid_gov_ops_browser_test'||database.search||database.hash||!proof||proof.length<32)throw Error('Dedicated local governance acceptance database and per-run proof required.');
const staffSecret=randomBytes(48).toString('hex'),customerSecret=randomBytes(48).toString('hex');
const client=new Client({connectionString:url});
await client.connect();
const ids={reporter:randomUUID(),otherCustomer:randomUUID(),target:randomUUID(),assigner:randomUUID(),reviewer:randomUUID(),alternate:randomUUID()};
try{
 const db=await client.query('select current_database() as db');
 if(db.rows[0]?.db!=='echogrid_gov_ops_browser_test')throw Error('Wrong fixture database');
 for(const id of [ids.reporter,ids.otherCustomer])await client.query("insert into customers(id,status) values($1,'active')",[id]);
 for(const [kind,id] of Object.entries(ids).filter(([k])=>!['reporter','otherCustomer'].includes(k))){
  await client.query("insert into users(id,email,full_name,password_hash,status,platform_role) values($1,$2,$3,'synthetic-not-a-login-password','active',$4)",[id,id+'@example.test','Synthetic '+kind,kind==='target'?'admin':null]);
 }
}finally{await client.end();}
const grants=JSON.stringify([[ids.assigner,'complaint:assign'],[ids.reviewer,'complaint:review'],[ids.alternate,'complaint:review'],[ids.target,'complaint:review']].map(([userId,scope])=>({userId,scope,expiresAt:Math.floor(Date.now()/1000)+3600,revoked:false})));
const objects=new Map<string,{bytes:Uint8Array;customMetadata?:Record<string,string>}>();
const bucket={
 async put(key:string,bytes:Uint8Array,options?:{customMetadata?:Record<string,string>}){if(objects.has(key))return null;objects.set(key,{bytes:bytes.slice(),...(options?.customMetadata?{customMetadata:options.customMetadata}:{})});return {key};},
 async get(key:string){const o=objects.get(key);return o?{size:o.bytes.length,customMetadata:o.customMetadata,arrayBuffer:async()=>o.bytes.slice().buffer}:null;},
};
const app=new Hono<{Bindings:Bindings}>();
app.get('/health',c=>c.body(null,204));
app.get('/__test/identities',async c=>{
 if(c.req.header('authorization')!=='Bearer '+proof)return c.body(null,404);
 const tokens=Object.fromEntries(await Promise.all(Object.entries(ids).map(async ([kind,id])=>[kind,kind==='reporter'||kind==='otherCustomer'?await signCustomerAccessToken(id,customerSecret):await signAccessToken(id,staffSecret)])));
 return c.json({ids,tokens},200,{'Cache-Control':'no-store'});
});
app.route('/api/v1/customer-complaints',customerComplaintRoutes);
app.route('/api/v1/staff-complaints',staffComplaintRoutes);
app.route('/api/v1/independent-governance',independentGovernanceRoutes);
app.route('/api/v1/customer-support',customerSupportRoutes);
app.route('/api/v1/business-support',businessSupportRoutes);
app.route('/api/v1/platform/support',platformSupportRoutes);
app.onError(errorHandler);
const rate={async limit(){return {success:true};}};
const env={ENVIRONMENT:'development',HYPERDRIVE:{connectionString:url},JWT_ACCESS_SECRET:staffSecret,CUSTOMER_JWT_SECRET:customerSecret,CUSTOMER_EMAIL_AUTH_ENABLED:'false',GOV_ENG_SUPPORT_SYNTHETIC_ENABLED:'true',GOV_ENG_APPEALS_SYNTHETIC_ENABLED:'true',GOV_OPS_CONFIDENTIAL_ENABLED:'true',GOV_OPS_REVIEW_GRANTS:grants,GOV_OPS_TEXT_EVIDENCE_ENABLED:'true',GOV_OPS_TEXT_EVIDENCE_BUCKET:bucket,GOV_OPS_EVIDENCE_AUDIT_KEY:randomBytes(48).toString('hex'),CUSTOMER_API_RATE_LIMITER:rate,PUBLIC_RATE_LIMITER:rate} as unknown as Bindings;
const server=createServer(async(incoming,outgoing)=>{
 try{
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of incoming){const data=Buffer.from(chunk);size+=data.length;if(size>65536){outgoing.writeHead(413);outgoing.end();return;}chunks.push(data);}
  const headers=new Headers();for(const [k,v] of Object.entries(incoming.headers)){if(typeof v==='string')headers.set(k,v);else if(Array.isArray(v))headers.set(k,v.join(', '));}
  const body=chunks.length?Buffer.concat(chunks):undefined;
  const request=new Request('http://127.0.0.1:8795'+(incoming.url??'/'),{method:incoming.method??'GET',headers,...(body?{body,duplex:'half'}:{})} as RequestInit);
  const pending:Promise<unknown>[]=[];
  const response=await app.fetch(request,env,{waitUntil(p:Promise<unknown>){pending.push(p);},passThroughOnException(){},props:{}} as ExecutionContext);
  for(const [k,v] of response.headers)outgoing.setHeader(k,v);
  outgoing.writeHead(response.status);outgoing.end(Buffer.from(await response.arrayBuffer()));await Promise.allSettled(pending);
 }catch{outgoing.writeHead(500);outgoing.end();}
});
server.listen(8795,'127.0.0.1');
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>server.close(()=>process.exit(0)));
