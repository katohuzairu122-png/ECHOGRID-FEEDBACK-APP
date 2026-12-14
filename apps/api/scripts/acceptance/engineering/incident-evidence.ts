import { parseFailureEvidence, traceKey, validTrace } from '../../../src/lib/engineering-failure-evidence';
export type IncidentEnv = { TECC_FAILURE_EVIDENCE_ENABLED?: string; TECC_FAILURE_EVIDENCE?: { get(key: string): Promise<string | null> } };
export async function lookupFailure(env: IncidentEnv, traceId: string) {
  if (env.TECC_FAILURE_EVIDENCE_ENABLED !== 'true' || !env.TECC_FAILURE_EVIDENCE) return {status:'not-configured' as const,evidence:null};
  if (!validTrace(traceId)) return {status:'invalid-reference' as const,evidence:null};
  try {
    const raw = await env.TECC_FAILURE_EVIDENCE.get(traceKey(traceId));
    if (!raw || raw.length > 2048) return {status:'not-observed' as const,evidence:null};
    const evidence = parseFailureEvidence(JSON.parse(raw),traceId);
    return evidence ? {status:'observed' as const,evidence} : {status:'not-observed' as const,evidence:null};
  } catch { return {status:'unavailable' as const,evidence:null}; }
}
