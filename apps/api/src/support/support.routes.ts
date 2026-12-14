import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import type { Database } from '../db/client';
import {liveGovernanceEnabled,openGovernanceDb} from './ops-runtime';
import type {GovernanceRuntimeEnv,GovernanceFeature} from './ops-runtime';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import type { AuditVariables } from '../middleware/audit';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { AppError } from '../lib/errors';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { ticketInput, transitionInput, submitSupportTicket, ownSupportTicket, listSupportQueue, advanceSupportTicket, listOwnSupportTickets, ownSupportHistory } from './support.service';

import { appealsEnabled } from './independent-review';
import { appealInput, appealDecisionInput, submitCustomerAppeal, ownCustomerAppeal, decideCustomerAppeal, submitAppeal, ownAppeal, listIndependentAppeals } from './support-appeals.service';

export function supportEnabled(env: GovernanceRuntimeEnv & Pick<Bindings, 'GOV_ENG_SUPPORT_SYNTHETIC_ENABLED'>): boolean {
  return (env.ENVIRONMENT === 'development' && env.GOV_ENG_SUPPORT_SYNTHETIC_ENABLED === 'true') || liveGovernanceEnabled(env,'support');
}
const gate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!supportEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  c.header('Cache-Control','no-store');
  await next();
});
const noImpersonation = createMiddleware<{ Bindings: Bindings; Variables: AuthVariables }>(async (c, next) => {
  if (c.get('impersonatedBy') || c.get('cashier')) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
const caseId = (value: string | undefined) => {
  const result = z.uuid().safeParse(value);
  if (!result.success) throw new AppError('Case unavailable.', 404, 'SUPPORT_CASE_NOT_FOUND');
  return result.data;
};
async function useDb<T>(c: Pick<Context<{ Bindings: Bindings }>, 'env' | 'executionCtx'>, fn: (db: Database) => Promise<T>, feature:GovernanceFeature='support'): Promise<T> {
  const { db, close } = await openGovernanceDb(c.env,feature);
  try { return await fn(db); } finally { c.executionCtx.waitUntil(close()); }
}
export const customerSupportRoutes = new Hono<{ Bindings: Bindings; Variables: CustomerAuthVariables }>();
customerSupportRoutes.use('*', gate, customerAuthenticate, rateLimitByCustomer());
customerSupportRoutes.post('/cases', async (c) => {
  const body = await parseJsonBody(c.req.raw,ticketInput);
  return ok(c, await useDb(c, (db) => submitSupportTicket(db,{ kind:'customer', id:c.get('customerId') },body)), 201);
});
customerSupportRoutes.get('/cases/:id', async (c) => ok(c,await useDb(c,(db)=>ownSupportTicket(db,{kind:'customer',id:c.get('customerId')},caseId(c.req.param('id'))))));
customerSupportRoutes.get('/cases', async (c) => ok(c, await useDb(c, (db) => listOwnSupportTickets(db, {kind:'customer',id:c.get('customerId')}))));
customerSupportRoutes.get('/cases/:id/history', async (c) => ok(c, await useDb(c, (db) => ownSupportHistory(db, {kind:'customer',id:c.get('customerId')},caseId(c.req.param('id'))))));
customerSupportRoutes.post('/cases/:id/appeal',async c=>{
  if(!appealsEnabled(c.env))throw new AppError('Not found.',404,'NOT_FOUND');
  const body=await parseJsonBody(c.req.raw,appealInput);
  return ok(c,await useDb(c,db=>submitCustomerAppeal(db,c.get('customerId'),caseId(c.req.param('id')),body)),201);
});
customerSupportRoutes.get('/cases/:id/appeal',async c=>{
  if(!appealsEnabled(c.env))throw new AppError('Not found.',404,'NOT_FOUND');
  return ok(c,await useDb(c,db=>ownCustomerAppeal(db,c.get('customerId'),caseId(c.req.param('id')))));
});
export const businessSupportRoutes = new Hono<{ Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables }>();
businessSupportRoutes.use('*', gate, authenticate, noImpersonation, resolveTenantContext, requireBusinessWideAccess);
businessSupportRoutes.post('/cases', async (c) => {
  const body = await parseJsonBody(c.req.raw,ticketInput);
  if (body.businessId && body.businessId !== c.get('businessId')) throw new AppError('Case unavailable.',404,'SUPPORT_CASE_NOT_FOUND');
  return ok(c,await useDb(c,(db)=>submitSupportTicket(db,{kind:'business',id:c.get('userId')},{...body,businessId:c.get('businessId')})),201);
});
businessSupportRoutes.get('/cases/:id',async(c)=>ok(c,await useDb(c,(db)=>ownSupportTicket(db,{kind:'business',id:c.get('userId')},caseId(c.req.param('id')),c.get('businessId')))));
businessSupportRoutes.get('/cases', async(c)=>ok(c,await useDb(c,(db)=>listOwnSupportTickets(db,{kind:'business',id:c.get('userId')},c.get('businessId')))));
businessSupportRoutes.get('/cases/:id/history',async(c)=>ok(c,await useDb(c,(db)=>ownSupportHistory(db,{kind:'business',id:c.get('userId')},caseId(c.req.param('id')),c.get('businessId')))));
businessSupportRoutes.post('/cases/:id/appeal',async c=>{
  if(!appealsEnabled(c.env))throw new AppError('Not found.',404,'NOT_FOUND');
  const body=await parseJsonBody(c.req.raw,appealInput);
  return ok(c,await useDb(c,db=>submitAppeal(db,{kind:'business',id:c.get('userId'),businessId:c.get('businessId')},caseId(c.req.param('id')),body)),201);
});
businessSupportRoutes.get('/cases/:id/appeal',async c=>{
  if(!appealsEnabled(c.env))throw new AppError('Not found.',404,'NOT_FOUND');
  return ok(c,await useDb(c,db=>ownAppeal(db,{kind:'business',id:c.get('userId'),businessId:c.get('businessId')},caseId(c.req.param('id')))));
});
export const platformSupportRoutes = new Hono<{ Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables }>();
platformSupportRoutes.use('*',gate,authenticate,noImpersonation,requirePlatformRole(['admin']));
platformSupportRoutes.get('/cases',async(c)=>ok(c,await useDb(c,(db)=>listSupportQueue(db,c.get('userId')))));
platformSupportRoutes.post('/cases/:id/transition',async(c)=>{
  const body=await parseJsonBody(c.req.raw,transitionInput);
  const result=await useDb(c,(db)=>advanceSupportTicket(db,c.get('userId'),caseId(c.req.param('id')),body.next,body.expectedRevision));
  c.set('auditAlreadyRecorded',true);
  return ok(c,result);
});

platformSupportRoutes.get('/appeals',async c=>{
  if(!appealsEnabled(c.env))throw new AppError('Not found.',404,'NOT_FOUND');
  return ok(c,await useDb(c,db=>listIndependentAppeals(db,c.env,c.get('userId'))));
});
platformSupportRoutes.post('/cases/:id/appeal/decision',async c=>{
  if(!appealsEnabled(c.env)||c.get('cashier')||c.get('impersonatedBy'))throw new AppError('Not found.',404,'NOT_FOUND');
  const body=await parseJsonBody(c.req.raw,appealDecisionInput);
  const result=await useDb(c,db=>decideCustomerAppeal(db,c.env,c.get('userId'),caseId(c.req.param('id')),body));
  c.set('auditAlreadyRecorded',true);
  return ok(c,result);
});
