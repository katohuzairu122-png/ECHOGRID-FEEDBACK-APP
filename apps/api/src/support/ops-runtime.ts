/** GOV-OPS: shared runtime is opt-in, separately bound and fail-closed. An operator
 * attestation is a configuration prerequisite, not independently verified Owner authorization.
 * No provider provisioning or production grants are performed here. */
import {z} from 'zod';
import {sql} from 'drizzle-orm';
import {createDb} from '../db/client';
import type {Bindings} from '../config/env';
import {AppError} from '../lib/errors';
export const governanceFeatures=['support','appeals','confidential'] as const;
export type GovernanceFeature=typeof governanceFeatures[number];
export const decisionIds=Array.from({length:14},(_,i)=>'GE-D'+String(i+1).padStart(2,'0'));
export type GovernanceRuntimeEnv=Pick<Bindings,'ENVIRONMENT'|'GOV_ENG_RELEASE_SHA'|'GOV_OPS_LIVE_SUPPORT_ENABLED'|'GOV_OPS_LIVE_APPEALS_ENABLED'|'GOV_OPS_LIVE_CONFIDENTIAL_ENABLED'|'GOV_OPS_ACTIVATION_APPROVAL'|'GOV_OPS_HYPERDRIVE'|'GOV_OPS_EXPECTED_BRANCH'|'GOV_OPS_EXPECTED_DATABASE'>;
const sha=z.string().regex(/^[a-f0-9]{40}$/);
const ref=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/);
const approval=z.strictObject({environment:z.enum(['staging','production']),commit:sha,expiresAt:z.number().int().positive(),features:z.array(z.enum(governanceFeatures)).min(1).max(3),decisions:z.array(z.strictObject({id:z.string(),reference:ref})).length(14),activationRef:ref,independentReviewRef:ref,provisioningRef:ref,acceptanceRef:ref});
const flags={support:'GOV_OPS_LIVE_SUPPORT_ENABLED',appeals:'GOV_OPS_LIVE_APPEALS_ENABLED',confidential:'GOV_OPS_LIVE_CONFIDENTIAL_ENABLED'} as const;
export function liveGovernanceEnabled(env:GovernanceRuntimeEnv,feature:GovernanceFeature,now=Math.floor(Date.now()/1000)){
 if(env.ENVIRONMENT==='development'||env[flags[feature]]!=='true'||(feature==='appeals'&&env.GOV_OPS_LIVE_SUPPORT_ENABLED!=='true'))return false;
 if(!env.GOV_OPS_HYPERDRIVE?.connectionString||!env.GOV_OPS_EXPECTED_BRANCH||!/^br-[a-z0-9-]{3,80}$/.test(env.GOV_OPS_EXPECTED_BRANCH)||!env.GOV_OPS_EXPECTED_DATABASE||!/^[a-zA-Z0-9_-]{1,63}$/.test(env.GOV_OPS_EXPECTED_DATABASE)||!env.GOV_OPS_ACTIVATION_APPROVAL||env.GOV_OPS_ACTIVATION_APPROVAL.length>16384)return false;
 try{
  const a=approval.parse(JSON.parse(env.GOV_OPS_ACTIVATION_APPROVAL));
  return a.environment===env.ENVIRONMENT&&a.commit===env.GOV_ENG_RELEASE_SHA&&a.expiresAt>now&&new Set(a.features).size===a.features.length&&a.features.includes(feature)&&(feature!=='appeals'||a.features.includes('support'))&&new Set(a.decisions.map(d=>d.id)).size===decisionIds.length&&decisionIds.every(id=>a.decisions.some(d=>d.id===id))&&a.activationRef!==a.independentReviewRef;
 }catch{return false;}
}
export const roleTablePermissions:Record<string,readonly string[]>={gov_eng_support_cases:['SELECT','INSERT'],gov_eng_support_case_events:['SELECT','INSERT'],gov_eng_support_appeals:['SELECT','INSERT'],gov_eng_complaints:['SELECT','INSERT'],gov_eng_complaint_events:['SELECT','INSERT'],gov_eng_support_audit:['SELECT','INSERT']};
export const roleColumnPermissions:Record<string,Record<string,readonly string[]>>={
 gov_eng_support_cases:{UPDATE:['status','revision','updated_at']},
 gov_eng_support_appeals:{UPDATE:['status','revision','reviewed_by','reviewed_at']},
 gov_eng_complaints:{UPDATE:['status','assigned_to','revision','outcome','updated_at']},
 users:{SELECT:['id','status','is_deleted','managed_business_id','platform_role']},
 user_business_roles:{SELECT:['user_id','business_id','role_id','branch_id','deleted_at']},
 roles:{SELECT:['id','business_id','is_system','name','is_deleted']},
 business_customer_memberships:{SELECT:['customer_id','business_id']},
};
export function grantsMatch(tables:readonly Record<string,unknown>[],columns:readonly Record<string,unknown>[]){
 if(tables.length>100||columns.length>500)return false;
 if(tables.some(r=>typeof r.tableName!=='string'||typeof r.verb!=='string')||columns.some(r=>typeof r.tableName!=='string'||typeof r.verb!=='string'||typeof r.columnName!=='string'))return false;
 const tk=new Set(tables.map(r=>String(r.tableName)+':'+String(r.verb))),ck=new Set(columns.map(r=>String(r.tableName)+':'+String(r.verb)+':'+String(r.columnName)));
 if(tk.size!==tables.length||ck.size!==columns.length)return false;
 const expectedTables=Object.entries(roleTablePermissions).flatMap(([name,verbs])=>verbs.map(v=>name+':'+v));
 const expectedColumns=Object.entries(roleColumnPermissions).flatMap(([name,groups])=>Object.entries(groups).flatMap(([verb,cols])=>cols.map(c=>name+':'+verb+':'+c)));
 return tk.size===expectedTables.length&&ck.size===expectedColumns.length&&expectedTables.every(k=>tk.has(k))&&expectedColumns.every(k=>ck.has(k));
}
export function governanceIdentityMatches(env:GovernanceRuntimeEnv,identity:Record<string,unknown>){
 const role='tentaship_gov_ops_'+env.ENVIRONMENT;
 return env.ENVIRONMENT!=='development'&&identity.db===env.GOV_OPS_EXPECTED_DATABASE&&identity.branch===env.GOV_OPS_EXPECTED_BRANCH&&identity.role===role&&identity.sessionRole===role&&['superuser','createDb','createRole','replication','bypassRls','broadRead','broadWrite','ownsObjects','memberOfRole','schemaCreate','dbCreate','publicRuntime','privilegedDefiner','ownsFunctions','ownsSchema'].every(k=>identity[k]===false);
}
const unavailable=()=>new AppError('Governance service unavailable.',503,'GOVERNANCE_UNAVAILABLE');
export async function openGovernanceDb(env:Bindings,feature:GovernanceFeature){
 if(env.ENVIRONMENT==='development')return createDb(env.HYPERDRIVE);
 if(!liveGovernanceEnabled(env,feature)||!env.GOV_OPS_HYPERDRIVE)throw unavailable();
 const conn=await createDb(env.GOV_OPS_HYPERDRIVE).catch(()=>{throw unavailable();});
 try{
  const q=await conn.db.execute(sql`select current_database() as db,current_user as role,session_user as "sessionRole",current_setting('neon.branch_id',true) as branch,r.rolsuper as superuser,r.rolcreatedb as "createDb",r.rolcreaterole as "createRole",r.rolreplication as replication,r.rolbypassrls as "bypassRls",pg_has_role(current_user,'pg_read_all_data','MEMBER') as "broadRead",pg_has_role(current_user,'pg_write_all_data','MEMBER') as "broadWrite",exists(select 1 from pg_class c where c.relowner=r.oid and c.relnamespace='public'::regnamespace) as "ownsObjects",exists(select 1 from pg_auth_members m where m.member=r.oid) as "memberOfRole",has_schema_privilege(current_user,'public','CREATE') as "schemaCreate",has_database_privilege(current_user,current_database(),'CREATE') as "dbCreate",exists(select 1 from pg_roles p where p.rolname='echogrid_app_runtime' and pg_has_role(current_user,p.oid,'MEMBER')) as "publicRuntime",exists(select 1 from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and has_function_privilege(current_user,p.oid,'EXECUTE')) as "privilegedDefiner",exists(select 1 from pg_proc p where p.proowner=r.oid and p.pronamespace='public'::regnamespace) as "ownsFunctions",exists(select 1 from pg_namespace n where n.nspowner=r.oid and n.nspname='public') as "ownsSchema" from pg_roles r where r.rolname=current_user`);
  if(!q.rows[0]||!governanceIdentityMatches(env,q.rows[0]))throw unavailable();
  // Verify *effective* grants, not just role names. Column-level permissions
  // are counted only where a corresponding table-wide permission is absent.
  const tables=await conn.db.execute(sql`select c.relname as "tableName",v.verb from pg_class c cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER')) v(verb) where c.relnamespace='public'::regnamespace and c.relkind in ('r','p','v','m','f') and has_table_privilege(current_user,c.oid,v.verb) limit 101`);
  const columns=await conn.db.execute(sql`select c.relname as "tableName",a.attname as "columnName",v.verb from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped cross join (values ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) v(verb) where c.relnamespace='public'::regnamespace and c.relkind in ('r','p','v','m','f') and not has_table_privilege(current_user,c.oid,v.verb) and has_column_privilege(current_user,c.oid,a.attnum,v.verb) limit 501`);
  if(!grantsMatch(tables.rows,columns.rows))throw unavailable();
  return conn;
 }catch{await conn.close().catch(()=>undefined);throw unavailable();}
}
