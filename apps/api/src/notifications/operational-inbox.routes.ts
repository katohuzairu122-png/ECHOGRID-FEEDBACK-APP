import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { createRepositories } from '../repositories';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { requirePermission } from '../middleware/require-permission';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import { requireVerificationPlatformPermission } from '../business-verification/verification-permissions';
import { AppError } from '../lib/errors';
import { ok } from '../lib/response';
import { parseJsonBody } from '../lib/validate';
import { OperationalInboxService, type InboxScope } from './operational-inbox.service';

type PlatformEnv = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables };
type BusinessEnv = { Bindings: Bindings; Variables: AuthVariables & TenantVariables };
const kind = z.enum(['business_registered','verification_submitted','member_joined','report_submitted','incident_reported','appeal_submitted']);
const markBody = z.strictObject({ kind, sourceId: z.uuid(), read: z.boolean() });
const prefBody = z.strictObject({ kind, enabled: z.boolean() });
const query = z.strictObject({
  unread: z.enum(['true','false']).default('false'),
  limit: z.coerce.number().int().min(1).max(50).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
type Operation<T> = (s: OperationalInboxService, scope: InboxScope) => Promise<T>;
function options(url: string) {
  const parsed = query.safeParse(Object.fromEntries(new URL(url).searchParams));
  if (!parsed.success) throw new AppError('Invalid inbox query.',400,'VALIDATION_ERROR');
  return { unreadOnly: parsed.data.unread==='true', limit:parsed.data.limit, offset:parsed.data.offset };
}
async function platform<T>(c: Context<PlatformEnv>, fn: Operation<T>) {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control','private, no-store');
    return ok(c, await fn(new OperationalInboxService(db), { userId:c.get('userId') }));
  } finally { c.executionCtx.waitUntil(close()); }
}
async function business<T>(c: Context<BusinessEnv>, fn: Operation<T>) {
  if (c.get('impersonatedBy') || c.get('cashier') || c.get('branchId')) throw new AppError('Business owner access required.',403,'OWNER_ACCESS_REQUIRED');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const businessId=c.get('businessId'), userId=c.get('userId');
    const repos=createRepositories(db);
    let owner=false;
    for (const grant of await repos.userBusinessRoles.listForUserAtBusiness(userId,businessId)) {
      if (grant.branchId===null && (await repos.roles.findById(grant.roleId,businessId))?.name==='Owner') { owner=true; break; }
    }
    if (!owner) throw new AppError('Business owner access required.',403,'OWNER_ACCESS_REQUIRED');
    c.header('Cache-Control','private, no-store');
    return ok(c, await fn(new OperationalInboxService(db), { userId,businessId }));
  } finally { c.executionCtx.waitUntil(close()); }
}

export const platformOperationalInboxRoutes = new Hono<PlatformEnv>();
platformOperationalInboxRoutes.use('*',authenticate,requirePlatformRole(['admin']),requireVerificationPlatformPermission('verification:review'));
platformOperationalInboxRoutes.get('/',c=>platform(c,(s,scope)=>s.list(scope,options(c.req.url))));
platformOperationalInboxRoutes.get('/unread-count',c=>platform(c,(s,scope)=>s.unreadCount(scope)));
platformOperationalInboxRoutes.patch('/read',c=>platform(c,async(s,scope)=>{
  const body=await parseJsonBody(c.req.raw,markBody);
  return s.mark(scope,body.kind,body.sourceId,body.read);
}));
platformOperationalInboxRoutes.patch('/preferences',c=>platform(c,async(s,scope)=>{
  const body=await parseJsonBody(c.req.raw,prefBody);
  return s.preference(scope,body.kind,body.enabled);
}));

export const businessOperationalInboxRoutes = new Hono<BusinessEnv>();
businessOperationalInboxRoutes.use('*',authenticate,resolveTenantContext,requireBusinessWideAccess,requirePermission('notifications:view'),requirePermission('loyalty:accounts:view'));
businessOperationalInboxRoutes.get('/',c=>business(c,(s,scope)=>s.list(scope,options(c.req.url))));
businessOperationalInboxRoutes.get('/unread-count',c=>business(c,(s,scope)=>s.unreadCount(scope)));
businessOperationalInboxRoutes.patch('/read',c=>business(c,async(s,scope)=>{
  const body=await parseJsonBody(c.req.raw,markBody);
  return s.mark(scope,body.kind,body.sourceId,body.read);
}));
businessOperationalInboxRoutes.patch('/preferences',c=>business(c,async(s,scope)=>{
  const body=await parseJsonBody(c.req.raw,prefBody);
  return s.preference(scope,body.kind,body.enabled);
}));
