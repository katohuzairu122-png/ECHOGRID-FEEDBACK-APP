import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { UnfinishedTasksService } from './unfinished-tasks.service';
import { GUIDED_REMINDER_WORKFLOWS } from '../db/schema/guided-task-reminders';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables };

/** GUIDED-UX-01D phase 1: GET /guided/unfinished. Read-only; business-wide staff only (cashiers, branch-scoped staff and impersonation are refused). */
export const guidedRoutes = new Hono<Env>();
guidedRoutes.use('*', authenticate, resolveTenantContext, requireBusinessWideAccess);
guidedRoutes.get('/unfinished', async (c) => {
  if (c.get('impersonatedBy') || c.get('cashier')) throw new AppError('Business staff access required.', 403, 'PERMISSION_DENIED');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'private, no-store');
    return ok(c, { tasks: await new UnfinishedTasksService(db).list(c.get('businessId'), c.get('permissions'), c.get('userId')) });
  } finally { c.executionCtx.waitUntil(close()); }
});

const reminderBody = z.object({ workflow: z.enum(GUIDED_REMINDER_WORKFLOWS), action: z.enum(['snooze', 'dismiss']) }).strict();
/** POST /guided/unfinished/reminder: the caller's own in-app snooze or dismissal. Never changes a draft, sends nothing and stores no content. */
guidedRoutes.post('/unfinished/reminder', async (c) => {
  if (c.get('impersonatedBy') || c.get('cashier')) throw new AppError('Business staff access required.', 403, 'PERMISSION_DENIED');
  const parsed = reminderBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new AppError('Invalid reminder request.', 422, 'VALIDATION_ERROR');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'private, no-store');
    const done = await new UnfinishedTasksService(db).setReminder(c.get('userId'), c.get('businessId'), c.get('permissions'), parsed.data.workflow, parsed.data.action);
    if (!done) throw new AppError('You cannot manage reminders for this workflow.', 403, 'PERMISSION_DENIED');
    return ok(c, { workflow: parsed.data.workflow, action: parsed.data.action });
  } finally { c.executionCtx.waitUntil(close()); }
});
