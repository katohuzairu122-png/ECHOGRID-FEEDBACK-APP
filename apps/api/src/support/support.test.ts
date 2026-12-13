import { describe, expect, it } from 'vitest';
import { ticketInput, canTransition, incidentProjection, transitionInput } from './support.service';
import { supportEnabled } from './support.routes';
const id = '123e4567-e89b-42d3-a456-426614174000';
describe('GOV-ENG-08 synthetic support contract',()=>{
  it('rejects arbitrary identity, content and status fields',()=>{
    expect(ticketInput.safeParse({requestId:id,category:'technical_issue'}).success).toBe(true);
    for(const field of ['customerId','actorId','status','reason','attachment','severity','businessIdOverride']){
      expect(ticketInput.safeParse({requestId:id,category:'technical_issue',[field]:'untrusted'}).success).toBe(false);
    }
  });
  it('allows only defined forward transitions',()=>{
    for(const [from,to] of [['open','triaged'],['triaged','escalated'],['triaged','resolved'],['escalated','resolved']] as const) expect(canTransition(from,to)).toBe(true);
    for(const [from,to] of [['open','resolved'],['resolved','open'],['escalated','triaged'],['open','open'],['unknown','triaged']] as const) expect(canTransition(from,to)).toBe(false);
  });
  it('requires a bounded expected revision and rejects client identity overrides',()=>{
    expect(transitionInput.safeParse({next:'triaged',expectedRevision:0}).success).toBe(true);
    for (const input of [{next:'triaged'},{next:'triaged',expectedRevision:-1},{next:'triaged',expectedRevision:4},{next:'triaged',expectedRevision:0.5},{next:'triaged',expectedRevision:0,actorId:id}]) {
      expect(transitionInput.safeParse(input).success).toBe(false);
    }
  });
  it('projects only case metadata and explicitly unverified trace reference',()=>{
    const input={id,category:'technical_issue',status:'escalated',traceId:id,actorId:'private',businessId:'private'};
    expect(incidentProjection(input)).toEqual({caseId:id,category:'technical_issue',status:'escalated',reportedTraceId:id,traceVerified:false});
  });
  it('cannot be enabled in staging or production, even with the flag',()=>{
    expect(supportEnabled({ENVIRONMENT:'development',GOV_ENG_SUPPORT_SYNTHETIC_ENABLED:'true'})).toBe(true);
    for(const environment of ['production','staging','development'] as const) expect(supportEnabled({ENVIRONMENT:environment,GOV_ENG_SUPPORT_SYNTHETIC_ENABLED:'false'})).toBe(false);
    for(const environment of ['production','staging'] as const) expect(supportEnabled({ENVIRONMENT:environment,GOV_ENG_SUPPORT_SYNTHETIC_ENABLED:'true'})).toBe(false);
  });
});
