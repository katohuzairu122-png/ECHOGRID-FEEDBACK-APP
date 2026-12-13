import { createMiddleware } from 'hono/factory';
import type { Bindings } from '../config/env';

export const TRACE_HEADER = 'X-Tentaship-Trace-Id';
const modules = ['auth','customer-auth','customer-session','customer-account','loyalty','b2b','billing','platform','branches','cashier-sessions','feedback','network','customer-support','business-support'] as const;
type TraceEvent = { event: 'tentaship.api.failure'; traceId: string; service: 'api'; module: string; status: number; release: string; environment: string };
export function moduleFor(path: string): string {
  if (path === '/health') return 'health';
  if (path === '/webhooks/stripe' || path.startsWith('/webhooks/stripe/')) return 'stripe-webhook';
  const candidate = path.split('/')[3];
  return path.startsWith('/api/v1/') && modules.some((item) => item === candidate) ? candidate! : 'other';
}
export function releaseFor(value: unknown): string {
  return typeof value === 'string' && /^[0-9a-f]{40}$/.test(value) ? value : 'unknown';
}
export function createRequestTrace(emit: (event: TraceEvent) => void = (event) => console.error(JSON.stringify(event))) {
  return createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
    if (c.env?.GOV_ENG_TRACE_ENABLED !== 'true') return next();
    const traceId = crypto.randomUUID();
    await next();
    c.header(TRACE_HEADER, traceId);
    if (c.res.status < 500) return;
    const environment = ['production','staging','development'].includes(c.env.ENVIRONMENT) ? c.env.ENVIRONMENT : 'unknown';
    try {
      emit({ event: 'tentaship.api.failure', traceId, service: 'api', module: moduleFor(c.req.path), status: c.res.status, release: releaseFor(c.env.GOV_ENG_RELEASE_SHA), environment });
    } catch {
      // Diagnostic delivery must never replace a response.
    }
  });
}
export const requestTrace = createRequestTrace();
