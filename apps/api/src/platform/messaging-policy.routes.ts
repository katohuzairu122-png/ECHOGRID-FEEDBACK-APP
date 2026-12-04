import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { createRepositories } from '../repositories';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { POLICY_BOUNDS } from '../messaging/messaging-policy';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables };

/**
 * MSG-A8: controlled platform administration of the new-conversation limit. Platform ADMIN only (support and billing cannot read or change it, a business
 * can never reach it). Every change needs a reason and is written to the audit log with the previous and new values. It carries no charge and does not
 * touch consent, blocking, tenant isolation or staff authorisation, which are enforced in the messaging service regardless of this setting.
 */
export const platformMessagingPolicyRoutes = new Hono<Env>();
platformMessagingPolicyRoutes.use('*', authenticate, requirePlatformRole(['admin']));

const updateSchema = z
  .object({
    newConversationsPerStaffPerHour: z.number().int().min(POLICY_BOUNDS.perStaffPerHour.min).max(POLICY_BOUNDS.perStaffPerHour.max),
    newConversationsPerBusinessPerHour: z.number().int().min(POLICY_BOUNDS.perBusinessPerHour.min).max(POLICY_BOUNDS.perBusinessPerHour.max).nullable(),
    reason: z.string().trim().min(10).max(500),
  })
  .strict();

const toDto = (p: Awaited<ReturnType<ReturnType<typeof createRepositories>['messagingPolicy']['get']>>) => ({
  newConversationsPerStaffPerHour: p.newConversationsPerStaffPerHour,
  newConversationsPerBusinessPerHour: p.newConversationsPerBusinessPerHour,
  version: p.version,
  isDefault: p.isDefault,
  updatedAt: p.updatedAt?.toISOString() ?? null,
  bounds: POLICY_BOUNDS,
});

platformMessagingPolicyRoutes.get('/', async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'no-store');
    return ok(c, toDto(await createRepositories(db).messagingPolicy.get()));
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

platformMessagingPolicyRoutes.put('/', async (c) => {
  const body = await parseJsonBody(c.req.raw, updateSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const repo = createRepositories(db).messagingPolicy;
    const before = await repo.get();
    const after = await repo.upsert(
      {
        newConversationsPerStaffPerHour: body.newConversationsPerStaffPerHour,
        newConversationsPerBusinessPerHour: body.newConversationsPerBusinessPerHour,
      },
      c.get('userId') as string,
    );
    c.set('auditMetadata', {
      action: 'platform.messaging_policy_changed',
      entityType: 'platform_messaging_policy',
      entityId: '1',
      details: {
        reason: body.reason,
        previous: { perStaffPerHour: before.newConversationsPerStaffPerHour, perBusinessPerHour: before.newConversationsPerBusinessPerHour },
        current: { perStaffPerHour: after.newConversationsPerStaffPerHour, perBusinessPerHour: after.newConversationsPerBusinessPerHour },
      },
    });
    return ok(c, toDto(after));
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
