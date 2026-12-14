import {describe,it,expect} from 'vitest';
import {readIdentityGroups,mappedStaff,relatedIdentities,hasIdentityConflict} from './identity-conflicts';
import type {IdentityEnv} from './identity-conflicts';
const staff='10000000-0000-4000-8000-000000000001',customer='10000000-0000-4000-8000-000000000002',alias='10000000-0000-4000-8000-000000000003',other='10000000-0000-4000-8000-000000000004';
const record={staffIds:[staff,alias],customerIds:[customer],engineeringStaffIds:[staff],reference:'synthetic-review',expiresAt:Math.floor(Date.now()/1000)+600};
const env:IdentityEnv={ENVIRONMENT:'production',GOV_OPS_IDENTITY_ATTESTATIONS:JSON.stringify([record])};
describe('explicit cross-account identity associations',()=>{
 it('rejects linked reporter, target and previous reviewer identities',()=>{expect(mappedStaff(env,staff,true)).toBe(true);expect(mappedStaff(env,alias,true)).toBe(false);expect(relatedIdentities(env,alias)).toContain(customer);expect(hasIdentityConflict(env,staff,customer)).toBe(true);expect(hasIdentityConflict(env,staff,alias)).toBe(true);expect(hasIdentityConflict(env,staff,other)).toBe(false);});
 it('requires a live staff attestation and refuses ambiguous, stale or malformed maps',()=>{expect(mappedStaff(env,other)).toBe(false);expect(hasIdentityConflict(env,other,customer)).toBe(true);expect(readIdentityGroups({ENVIRONMENT:'production'})).toBeNull();for(const rows of [[record,record],[{...record,engineeringStaffIds:[other]}],[{...record,expiresAt:1}],[{...record,extra:'unverified'}]])expect(readIdentityGroups({...env,GOV_OPS_IDENTITY_ATTESTATIONS:JSON.stringify(rows)})).toBeNull();});
 it('keeps existing synthetic UUID-only tests working without claiming engineering identity',()=>{const dev={ENVIRONMENT:'development' as const};expect(mappedStaff(dev,staff)).toBe(true);expect(mappedStaff(dev,staff,true)).toBe(false);expect(hasIdentityConflict(dev,staff,staff)).toBe(true);expect(hasIdentityConflict(dev,staff,other)).toBe(false);});
});
