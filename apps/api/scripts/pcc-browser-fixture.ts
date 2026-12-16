/** Synthetic local-only browser acceptance for the Platform Control Console (PCC-01..16).
 * Mounts the REAL authenticate/requirePlatformRole middleware and the REAL console routers against a disposable database.
 * No production index changes, no external provider calls. The signing secrets are random per run and never packaged. */
import {createServer} from 'node:http';
import {randomBytes,randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {Hono} from 'hono';
import {signAccessToken} from '../src/auth/jwt';
import {errorHandler} from '../src/lib/error-handler';
import {authRoutes} from '../src/auth/auth.routes';
import {platformBusinessRoutes} from '../src/platform/business-directory.routes';
import {platformCustomerRoutes} from '../src/platform/customer-directory.routes';
import {platformCommandCentreRoutes} from '../src/platform/command-centre.routes';
import {platformDepartmentOverviewRoutes} from '../src/platform/department-overviews.routes';
import {platformStaffAccessRoutes} from '../src/platform/staff-access.routes';
import {platformConfigGovernanceRoutes} from '../src/platform/config-governance.routes';
import type {Bindings} from '../src/config/env';
const url=process.env.DATABASE_URL??'';
const proof=process.env.PCC_BROWSER_FIXTURE_KEY;
const database=new URL(url||'postgresql://localhost/invalid');
if(process.env.CI!=='true'||process.env.PCC_BROWSER_TEST_ONLY!=='true'||database.protocol!=='postgresql:'||!['localhost','127.0.0.1'].includes(database.hostname)||database.pathname!=='/echogrid_pcc_browser_test'||database.search||database.hash||!proof||proof.length<32)throw Error('Disposable PCC CI fixture only.');
const staffSecret=randomBytes(48).toString('hex');
const client=new Client({connectionString:url});
await client.connect();
const ids={support:randomUUID(),billing:randomUUID(),admin:randomUUID(),noRole:randomUUID()};
try{
 const db=await client.query('select current_database() as db');
 if(db.rows[0]?.db!=='echogrid_pcc_browser_test')throw Error('Wrong fixture database');
 const roles:Record<keyof typeof ids,string|null>={support:'support',billing:'billing',admin:'admin',noRole:null};
 for(const [kind,id] of Object.entries(ids))await client.query("insert into users(id,email,full_name,password_hash,status,platform_role) values($1,$2,$3,'synthetic-not-a-login-password','active',$4)",[id,id+'@example.test','Synthetic '+kind,roles[kind as keyof typeof ids]]);
 // A few customers so the console shows non-empty, real counts (no names are ever returned by the overview routes).
 for(let i=0;i<3;i++)await client.query("insert into customers(id,status) values($1,'active')",[randomUUID()]);
}finally{await client.end();}
const app=new Hono<{Bindings:Bindings}>();
app.get('/health',c=>c.body(null,204));
app.get('/__test/identities',async c=>{
 if(c.req.header('authorization')!=='Bearer '+proof)return c.body(null,404);
 const tokens=Object.fromEntries(await Promise.all(Object.entries(ids).map(async ([kind,id])=>[kind,await signAccessToken(id,staffSecret)])));
 return c.json({ids,tokens},200,{'Cache-Control':'no-store'});
});
app.route('/api/v1/auth',authRoutes);
app.route('/api/v1/platform/businesses',platformBusinessRoutes);
app.route('/api/v1/platform/customers',platformCustomerRoutes);
app.route('/api/v1/platform/command-centre',platformCommandCentreRoutes);
app.route('/api/v1/platform/command-centre',platformDepartmentOverviewRoutes);
app.route('/api/v1/platform/staff',platformStaffAccessRoutes);
app.route('/api/v1/platform/configuration',platformConfigGovernanceRoutes);
app.onError(errorHandler);
const rate={async limit(){return {success:true};}};
const env={ENVIRONMENT:'development',HYPERDRIVE:{connectionString:url},JWT_ACCESS_SECRET:staffSecret,GOV_ENG_SUPPORT_SYNTHETIC_ENABLED:'false',NETWORK_FEED_ENABLED:'false',TENTASHIP_BADGES_ENABLED:'false',TENTASHIP_SHUFFLE_ENABLED:'false',TENTASHIP_DROPS_ENABLED:'false',AUTH_RATE_LIMITER:rate,API_RATE_LIMITER:rate} as unknown as Bindings;
const server=createServer(async(incoming,outgoing)=>{
 try{
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of incoming){const data=Buffer.from(chunk);size+=data.length;if(size>65536){outgoing.writeHead(413);outgoing.end();return;}chunks.push(data);}
  const headers=new Headers();for(const [k,v] of Object.entries(incoming.headers)){if(typeof v==='string')headers.set(k,v);else if(Array.isArray(v))headers.set(k,v.join(', '));}
  const body=chunks.length?Buffer.concat(chunks):undefined;
  const request=new Request('http://127.0.0.1:8796'+(incoming.url??'/'),{method:incoming.method??'GET',headers,...(body?{body,duplex:'half'}:{})} as RequestInit);
  const pending:Promise<unknown>[]=[];
  const response=await app.fetch(request,env,{waitUntil(p:Promise<unknown>){pending.push(p);},passThroughOnException(){},props:{}} as ExecutionContext);
  for(const [k,v] of response.headers)outgoing.setHeader(k,v);
  outgoing.writeHead(response.status);outgoing.end(Buffer.from(await response.arrayBuffer()));await Promise.allSettled(pending);
 }catch{outgoing.writeHead(500);outgoing.end();}
});
server.listen(8796,'127.0.0.1');
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>server.close(()=>process.exit(0)));
