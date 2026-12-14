import {describe,it,expect} from 'vitest';
import {confidentialEnabled,confidentialGrant,complaintInput,decisionInput,noComplaintConflict} from './confidential-policy';
import type {ConfidentialEnv} from './confidential-policy';
const id='123e4567-e89b-42d3-a456-426614174000',target='123e4567-e89b-42d3-a456-426614174001';
const row={userId:id,scope:'complaint:review',expiresAt:1000,revoked:false};
const env:ConfidentialEnv={ENVIRONMENT:'development',GOV_OPS_CONFIDENTIAL_ENABLED:'true',GOV_OPS_REVIEW_GRANTS:JSON.stringify([row])};
describe('confidential authority boundary',()=>{
 it('denies shared environments and absent flags even with grants',()=>{for(const ENVIRONMENT of ['staging','production'] as const)expect(confidentialEnabled({...env,ENVIRONMENT})).toBe(false);expect(confidentialEnabled({...env,GOV_OPS_CONFIDENTIAL_ENABLED:'false'})).toBe(false);});
 it('rejects other scopes, expiration, duplicate and malformed grants',()=>{expect(confidentialGrant(env,id,'complaint:review',999)).toBe(true);expect(confidentialGrant(env,id,'complaint:assign',999)).toBe(false);expect(confidentialGrant(env,id,'complaint:review',1000)).toBe(false);for(const rows of [[row,row],[{...row,revoked:true}],[{...row,extra:'admin'}]])expect(confidentialGrant({...env,GOV_OPS_REVIEW_GRANTS:JSON.stringify(rows)},id,'complaint:review',999)).toBe(false);});
 it('rejects conflicted identities, arbitrary evidence content and incomplete outcomes',()=>{expect(noComplaintConflict(id,id,target)).toBe(false);expect(noComplaintConflict(target,id,target)).toBe(false);const input={requestId:id,targetUserId:target,targetKind:'engineering',reason:'other'};expect(complaintInput.safeParse(input).success).toBe(true);expect(complaintInput.safeParse({...input,privateText:'unsafe'}).success).toBe(false);expect(decisionInput.safeParse({id,next:'resolved',expectedRevision:2}).success).toBe(false);});
});
