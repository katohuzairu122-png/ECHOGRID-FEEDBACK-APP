import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { CONTROL_KEYS, RUNTIME_WRITE_ALLOW_LIST, classifyControl, describeAuthority, isRuntimeWritable } from './config-registry';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables };

/**
 * PCC-18D (Owner decision D-3). Configuration governance: a read-only catalogue of every runtime control with its authority class and current state, and a
 * change endpoint whose ONLY outcome today is a refusal, because the runtime write allow-list is empty (the Owner has approved the mechanism but not named a
 * key). The refusal is audited with the actor, key and reason so attempts are visible. Values are only the exact "true"/not-"true" state of a boolean control;
 * secrets and credentials are never read. Admin-only.
 */
export const platformConfigGovernanceRoutes = new Hono<Env>();
platformConfigGovernanceRoutes.use('*', authenticate);

const changeSchema = z.object({ enabled: z.boolean(), reason: z.string().trim().min(8).max(500) }).strict();

platformConfigGovernanceRoutes.get('/', requirePlatformRole(['admin']), async (c) => {
  const env = c.env as unknown as Record<string, unknown>;
  const controls = CONTROL_KEYS.map((key) => {
    const cls = classifyControl(key);
    return { key, class: cls, authority: describeAuthority(cls), enabled: env[key] === 'true', runtimeWritable: isRuntimeWritable(key) };
  });
  c.header('Cache-Control', 'no-store');
  return ok(c, { runtimeWriteAllowList: RUNTIME_WRITE_ALLOW_LIST, controls });
});

platformConfigGovernanceRoutes.put('/:key', requirePlatformRole(['admin']), async (c) => {
  const key = c.req.param('key');
  if (!CONTROL_KEYS.includes(key)) throw new AppError('Unknown configuration key.', 404, 'CONFIG_KEY_UNKNOWN');
  const body = await parseJsonBody(c.req.raw, changeSchema);
  const cls = classifyControl(key);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    await db.execute(sql`insert into audit_log(actor_user_id, action, entity_type, metadata) values (${c.get('userId')}::uuid, 'platform.config_change_refused', 'platform_config', ${JSON.stringify({ key, class: cls, requested: body.enabled, reason: body.reason })}::jsonb)`);
  } finally { c.executionCtx.waitUntil(close()); }
  throw new AppError('This control cannot be changed at runtime. It changes only through its governed process.', 403, 'CONFIG_NOT_RUNTIME_WRITABLE', { class: cls });
});
