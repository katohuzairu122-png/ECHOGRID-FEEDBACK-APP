import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { handleEngineering } from './engineering-worker';
import { supportEnabled } from '../../../src/support/support.routes';
import { appealsEnabled } from '../../../src/support/independent-review';
const root=resolve(__dirname,'../../../../..');
const source=(path:string)=>readFileSync(resolve(root,path),'utf8');
describe('GOV-ENG-14 integrated source acceptance',()=>{
 it('keeps all engineering pages private even when diagnostics are configured',async()=>{
   for(const path of ['/','/architecture','/development','/infrastructure','/database','/diagnostics','/incidents','/releases','/security','/integrations','/recovery','/audit']){
     const r=await handleEngineering(new Request('https://engineering.invalid'+path,{headers:{authorization:'Bearer staff-token','cf-access-authenticated-user-email':'fake@example.invalid'}}),{TECC_ENABLED:'true',TECC_ACCESS_POLICY_ATTESTED:'true',TECC_AUDIT_ENABLED:'true',TECC_RELEASE_REVIEW_ENABLED:'true'},()=>{});
     expect(r.status).toBe(404);expect(r.headers.get('Cache-Control')).toContain('no-store');
   }
 });
 it('never allows development support or appeals in shared environments',()=>{
   for(const ENVIRONMENT of ['staging','production'] as const){
     const env={ENVIRONMENT,GOV_ENG_SUPPORT_SYNTHETIC_ENABLED:'true',GOV_ENG_APPEALS_SYNTHETIC_ENABLED:'true'};
     expect(supportEnabled(env)).toBe(false);expect(appealsEnabled(env)).toBe(false);
   }
 });
 it('keeps the private worker default-off and unbound in source',()=>{
   const config=source('apps/api/scripts/acceptance/engineering/wrangler.engineering.toml');
   for(const key of ['TECC_ENABLED','TECC_ACCESS_POLICY_ATTESTED','TECC_INFRA_DIAGNOSTICS_ENABLED','TECC_DATABASE_DIAGNOSTICS_ENABLED','TECC_FAILURE_EVIDENCE_ENABLED','TECC_RELEASE_REVIEW_ENABLED','TECC_RECOVERY_REVIEW_ENABLED','TECC_AUDIT_ENABLED'])expect(config).toContain(key+' = "false"');
   expect(config).toContain('workers_dev = false');expect(config).toContain('preview_urls = false');expect(config).not.toContain('[[d1_databases]]');
 });
 it('retains separate migration authority and restricted support storage',()=>{
   const manifest=JSON.parse(source('apps/api/scripts/runtime-role/runtime-role-manifest.json'));
   expect(manifest.tables.gov_eng_support_cases.class).toBe('NO_ACCESS');
   expect(manifest.tables.gov_eng_support_case_events.class).toBe('NO_ACCESS');
   const journal=JSON.parse(source('apps/api/drizzle/meta/_journal.json'));
   expect(journal.entries.filter((e:{tag:string})=>e.tag==='0173_gov_eng_support_cases')).toHaveLength(1);
   expect(journal.entries.filter((e:{tag:string})=>e.tag==='0174_gov_ops_confidential_review')).toHaveLength(1);
 });
});
