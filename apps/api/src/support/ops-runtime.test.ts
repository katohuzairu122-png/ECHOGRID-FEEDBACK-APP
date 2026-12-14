import {describe,it,expect} from 'vitest';
import {liveGovernanceEnabled,governanceIdentityMatches,decisionIds,grantsMatch,roleTablePermissions,roleColumnPermissions} from './ops-runtime';
import type {GovernanceRuntimeEnv} from './ops-runtime';
const commit='a'.repeat(40);
const approved={environment:'staging',commit,expiresAt:1000,features:['support','appeals','confidential'],decisions:decisionIds.map(id=>({id,reference:'synthetic-'+id})),activationRef:'synthetic-activation',independentReviewRef:'synthetic-review',provisioningRef:'synthetic-provisioning',acceptanceRef:'synthetic-acceptance'};
const env:GovernanceRuntimeEnv={ENVIRONMENT:'staging',GOV_ENG_RELEASE_SHA:commit,GOV_OPS_LIVE_SUPPORT_ENABLED:'true',GOV_OPS_LIVE_APPEALS_ENABLED:'true',GOV_OPS_LIVE_CONFIDENTIAL_ENABLED:'true',GOV_OPS_EXPECTED_BRANCH:'br-synthetic',GOV_OPS_EXPECTED_DATABASE:'neondb',GOV_OPS_HYPERDRIVE:{connectionString:'synthetic-only'} as Hyperdrive,GOV_OPS_ACTIVATION_APPROVAL:JSON.stringify(approved)};
describe('GOV-OPS shared runtime activation boundary',()=>{
 it('requires matching environment, exact release, all decision references, independent evidence and distinct feature switches',()=>{
 expect(liveGovernanceEnabled(env,'support',999)).toBe(true);expect(liveGovernanceEnabled(env,'appeals',999)).toBe(true);expect(liveGovernanceEnabled(env,'confidential',999)).toBe(true);
 for(const e of [{ENVIRONMENT:'production' as const},{GOV_ENG_RELEASE_SHA:'b'.repeat(40)},{GOV_OPS_HYPERDRIVE:undefined},{GOV_OPS_ACTIVATION_APPROVAL:undefined},{GOV_OPS_LIVE_SUPPORT_ENABLED:'false'}])expect(liveGovernanceEnabled({...env,...e},'appeals',999)).toBe(false);
 expect(liveGovernanceEnabled(env,'support',1000)).toBe(false);
 for(const change of [{decisions:approved.decisions.slice(1)},{features:['appeals']},{independentReviewRef:approved.activationRef},{environment:'production'}])expect(liveGovernanceEnabled({...env,GOV_OPS_ACTIVATION_APPROVAL:JSON.stringify({...approved,...change})},'support',999)).toBe(false);
 });
 it('requires exactly the scoped table and column grants, including denial of general audit or customer-table access',()=>{
 const tables=Object.entries(roleTablePermissions).flatMap(([tableName,verbs])=>verbs.map(verb=>({tableName,verb})));
 const columns=Object.entries(roleColumnPermissions).flatMap(([tableName,groups])=>Object.entries(groups).flatMap(([verb,cols])=>cols.map(columnName=>({tableName,verb,columnName}))));
 expect(grantsMatch(tables,columns)).toBe(true);
 expect(grantsMatch([...tables,{tableName:'audit_log',verb:'SELECT'}],columns)).toBe(false);
 expect(grantsMatch(tables.slice(1),columns)).toBe(false);
 expect(grantsMatch(tables,[...columns,{tableName:'users',verb:'SELECT',columnName:'password_hash'}])).toBe(false);
 });
 it('refuses mismatched and privileged connection identities',()=>{
 const identity={db:'neondb',branch:'br-synthetic',role:'tentaship_gov_ops_staging',sessionRole:'tentaship_gov_ops_staging',superuser:false,createDb:false,createRole:false,replication:false,bypassRls:false,broadRead:false,broadWrite:false,ownsObjects:false,memberOfRole:false,schemaCreate:false,dbCreate:false,publicRuntime:false,privilegedDefiner:false,ownsFunctions:false,ownsSchema:false};
 expect(governanceIdentityMatches(env,identity)).toBe(true);
 for(const delta of [{branch:'br-other'},{role:'neondb_owner'},{sessionRole:'other'},{bypassRls:true},{memberOfRole:true},{ownsObjects:true},{publicRuntime:true},{broadRead:undefined}])expect(governanceIdentityMatches(env,{...identity,...delta})).toBe(false);
 });
});
