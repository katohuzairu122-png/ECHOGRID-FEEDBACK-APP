export type FailureEvidence = { event: 'tentaship.api.failure'; traceId: string; service: 'api'; module: string; status: number; release: string; environment: string };
export const validTrace = (value: string) => /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const modules = new Set(['auth','customer-auth','customer-session','customer-account','loyalty','b2b','billing','platform','branches','cashier-sessions','feedback','network','customer-support','business-support','health','stripe-webhook','other']);
export function parseFailureEvidence(value: unknown, traceId: string): FailureEvidence | null {
  if (!validTrace(traceId) || typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const e = value as Record<string,unknown>;
  if (e.event !== 'tentaship.api.failure' || e.traceId !== traceId || e.service !== 'api' || typeof e.module !== 'string' || !modules.has(e.module) || typeof e.status !== 'number' || !Number.isInteger(e.status) || e.status < 500 || e.status > 599 || typeof e.release !== 'string' || !/^(unknown|[a-f0-9]{40})$/.test(e.release) || typeof e.environment !== 'string' || !['production','staging','development','unknown'].includes(e.environment)) return null;
  return {event:'tentaship.api.failure',traceId,service:'api',module:e.module,status:e.status,release:e.release,environment:e.environment};
}
export const traceKey = (id: string) => 'failure:v1:' + id;
