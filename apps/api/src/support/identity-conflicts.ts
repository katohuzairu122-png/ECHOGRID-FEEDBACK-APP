/** Private, expiring Owner-maintained identity associations. Not identity discovery:
 * no inference from email, name, phone or other unverified personal attributes.
 * Shared reviewer operations require an explicit mapped staff identity.
 */
import {z} from 'zod';
import type {Bindings} from '../config/env';
import {sql} from 'drizzle-orm';
export type IdentityEnv=Pick<Bindings,'ENVIRONMENT'|'GOV_OPS_IDENTITY_ATTESTATIONS'>;
const group=z.strictObject({staffIds:z.array(z.uuid()).min(1).max(10),customerIds:z.array(z.uuid()).max(20),engineeringStaffIds:z.array(z.uuid()).max(10),reference:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/),expiresAt:z.number().int().positive()});
type Group=z.infer<typeof group>;
export function readIdentityGroups(env:IdentityEnv,now=Math.floor(Date.now()/1000)):Group[]|null{
 if(!env.GOV_OPS_IDENTITY_ATTESTATIONS)return env.ENVIRONMENT==='development'?[]:null;
 if(env.GOV_OPS_IDENTITY_ATTESTATIONS.length>65536)return null;
 try{
  const rows=z.array(group).max(100).parse(JSON.parse(env.GOV_OPS_IDENTITY_ATTESTATIONS));
  const seen=new Set<string>();
  for(const row of rows){
   row.staffIds=row.staffIds.map(v=>v.toLowerCase());row.customerIds=row.customerIds.map(v=>v.toLowerCase());row.engineeringStaffIds=row.engineeringStaffIds.map(v=>v.toLowerCase());
   if(row.expiresAt<=now||new Set(row.engineeringStaffIds).size!==row.engineeringStaffIds.length||!row.engineeringStaffIds.every(id=>row.staffIds.includes(id)))return null;
   for(const id of [...row.staffIds,...row.customerIds]){if(seen.has(id))return null;seen.add(id);}
  }
  return rows;
 }catch{return null;}
}
export function mappedStaff(env:IdentityEnv,id:string,engineering=false,now=Math.floor(Date.now()/1000)){
 const rows=readIdentityGroups(env,now);if(!rows)return false;
 if(env.ENVIRONMENT==='development'&&!env.GOV_OPS_IDENTITY_ATTESTATIONS)return !engineering;
 return rows.some(r=>(engineering?r.engineeringStaffIds:r.staffIds).includes(id.toLowerCase()));
}
export function relatedIdentities(env:IdentityEnv,id:string,now=Math.floor(Date.now()/1000)):string[]|null{
 const rows=readIdentityGroups(env,now);if(!rows)return null;
 const key=id.toLowerCase();const found=rows.find(r=>r.staffIds.includes(key)||r.customerIds.includes(key));
 if(!found&&env.ENVIRONMENT!=='development')return null;
 return found?[...found.staffIds,...found.customerIds]:[key];
}
export function hasIdentityConflict(env:IdentityEnv,staffId:string,...participants:string[]){
 const related=relatedIdentities(env,staffId);
 return !related||participants.some(id=>related.includes(id.toLowerCase()));
}
/** Call only with a nonempty set of validated UUIDs. Values remain parameters. */
export const identitySqlList=(ids:readonly string[])=>sql.join(ids.map(id=>sql`${id}::uuid`),sql`,`);
