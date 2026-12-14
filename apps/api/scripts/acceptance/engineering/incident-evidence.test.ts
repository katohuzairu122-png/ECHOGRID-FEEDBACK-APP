import { describe, expect, it } from 'vitest';
import { lookupFailure } from './incident-evidence';
const traceId='123e4567-e89b-42d3-a456-426614174000';
const event={event:'tentaship.api.failure',traceId,service:'api',module:'loyalty',status:500,release:'a'.repeat(40),environment:'development'};
describe('GOV-ENG-07B failure evidence',()=>{
  it('is disabled and never queries unconfigured storage',async()=>{expect((await lookupFailure({},traceId)).status).toBe('not-configured');});
  it('performs only exact-key reads and strips unknown fields',async()=>{
    const result=await lookupFailure({TECC_FAILURE_EVIDENCE_ENABLED:'true',TECC_FAILURE_EVIDENCE:{get:async(key)=>{expect(key).toBe('failure:v1:'+traceId);return JSON.stringify({...event,secret:'never display'});}}},traceId);
    expect(result).toEqual({status:'observed',evidence:event});
  });
  it('rejects malformed references and mismatched or unsafe evidence',async()=>{
    for(const bad of [{...event,traceId:'wrong'},{...event,module:'<script>'},{...event,status:200},{...event,release:'private'}]){
      expect((await lookupFailure({TECC_FAILURE_EVIDENCE_ENABLED:'true',TECC_FAILURE_EVIDENCE:{get:async()=>JSON.stringify(bad)}},traceId)).status).toBe('not-observed');
    }
    expect((await lookupFailure({TECC_FAILURE_EVIDENCE_ENABLED:'true',TECC_FAILURE_EVIDENCE:{get:async()=>{throw Error('unexpected read');}}},'bad')).status).toBe('invalid-reference');
  });
});