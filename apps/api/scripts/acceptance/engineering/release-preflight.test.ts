import {describe,it,expect} from 'vitest';
import {inspectReleasePreparation,requiredEvidence} from './release-preflight';
import type {Evidence} from './release-preflight';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const commit='a'.repeat(40);
const evidence:Evidence[]=requiredEvidence.map(kind=>({kind,commit,status:'verified',reference:'synthetic evidence'}));
const base={candidate:commit,main:commit,journalCount:174,observedCount:173,expectedPendingCount:1,evidence};
describe('GOV-ENG-FINAL-06 offline release evidence',()=>{
 it('never authorizes execution or activation even with complete evidence',()=>{
  expect(inspectReleasePreparation(base)).toEqual({status:'evidence-complete',blockers:[],executionAuthorized:false,activationAuthorized:false});
 });
 it('fails closed for stale commits, missing counts, wrong counts and ahead database',()=>{
  for(const update of [{main:'b'.repeat(40)},{observedCount:null},{observedCount:175},{expectedPendingCount:0},{journalCount:NaN}])expect(inspectReleasePreparation({...base,...update}).status).toBe('blocked');
 });
 it('rejects missing, duplicate, stale, failed and unreferenced evidence',()=>{
  const [first,...rest]=evidence;
  for(const entries of [rest,evidence.concat(first!),[{...first!,commit:'b'.repeat(40)},...rest],[{...first!,status:'failed' as const},...rest],[{...first!,reference:''},...rest]])expect(inspectReleasePreparation({...base,evidence:entries}).status).toBe('blocked');
 });
 it('keeps release preparation separate from runtime and database execution',()=>{
  const root=resolve(__dirname,'../../../../..');
  const read=(path:string)=>readFileSync(resolve(root,path),'utf8');
  const manifest=JSON.parse(read('apps/api/scripts/acceptance/engineering/release-preparation-manifest.json'));
  const journal=JSON.parse(read('apps/api/drizzle/meta/_journal.json'));
  // Future journal extensions require a refreshed observed-prefix assessment, not a frozen global count.
  expect(journal.entries[manifest.migration.candidateCount-1]?.tag).toBe(manifest.migration.lastTag);
  expect(journal.entries.filter((e:{tag:string})=>e.tag==='0174_gov_ops_confidential_review')).toHaveLength(1);
  expect(manifest.authorization).toBe('none');
  const config=read('apps/api/scripts/acceptance/engineering/wrangler.engineering.toml');
  for(const name of manifest.flags.engineering as string[])expect(config).toContain(name+' = "false"');
  const migrate=read('.github/workflows/migrate-production.yml');
  expect(migrate).toContain('workflow_dispatch:');
  expect(migrate).toContain('environment: production');
  expect(migrate).toContain('"$DISPATCH_REF" = "refs/heads/main"');
  expect(migrate).toContain('"$RUN_SHA" = "$EXPECTED_COMMIT"');
  expect(read('.github/workflows/deploy-production.yml')).not.toContain('wrangler.engineering.toml');
 });
});
