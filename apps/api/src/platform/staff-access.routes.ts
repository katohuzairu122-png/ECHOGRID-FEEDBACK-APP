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
import { resolveNetworkAuthority } from './network-authority';
import { deliverStaffInvitationEmail } from './staff-invitation-email';
import { PLATFORM_PERMISSIONS, isPlatformPermission, roleMayHoldGrant } from './platform-permissions';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables };

/**
 * PCC-18C (Owner decisions D-1 option A and D-2 option B). Platform staff access management over the EXISTING users.platform_role / users.status columns and
 * the existing session table; no parallel authorization system.
 *
 *  - Reading is admin-only. Staff are platform employees, not customers, so ACCESS_MODEL_01 D3 (customer data) is not widened.
 *  - Role changes, reactivation, deactivation and grants are the verified platform OWNER's alone, re-resolved from the database under row locks.
 *  - Suspension and session revocation (emergency revocation) are also open to administrators, but never against an administrator or the owner.
 *  - Nobody changes their own access; the owner cannot be changed through the console; the last active administrator cannot be removed.
 *  - Every change records who, what, previous and new value and the mandatory reason in the append-only audit log, and revokes the target's sessions where
 *    access shrinks. A suspended account is refused by `requirePlatformRole` on its very next request.
 */
export const platformStaffAccessRoutes = new Hono<Env>();
platformStaffAccessRoutes.use('*', authenticate);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reason = z.string().trim().min(8).max(500);
const roleSchema = z.object({ role: z.enum(['support', 'billing', 'admin']).nullable(), reason }).strict();
const statusSchema = z.object({ status: z.enum(['active', 'suspended', 'deactivated']), reason }).strict();
const reasonOnly = z.object({ reason }).strict();
const grantSchema = z.object({ permission: z.string().refine(isPlatformPermission, 'Unknown permission.'), reason, expiresAt: z.string().datetime().optional() }).strict();

type Tx = Parameters<Parameters<Awaited<ReturnType<typeof createDb>>['db']['transaction']>[0]>[0];
type StaffRow = { id: string; status: string; platform_role: string | null; managed_business_id: string | null; deleted: boolean };

async function audit(tx: Tx, actor: string, action: string, entityId: string, metadata: Record<string, unknown>) {
  await tx.execute(sql`insert into audit_log(actor_user_id, action, entity_type, entity_id, metadata) values (${actor}::uuid, ${action}, 'platform_staff', ${entityId}::uuid, ${JSON.stringify(metadata)}::jsonb)`);
}

async function revokeSessions(tx: Tx, userId: string): Promise<number> {
  const r = await tx.execute(sql`update refresh_tokens set revoked_at = now() where user_id = ${userId}::uuid and revoked_at is null returning id`);
  return r.rows.length;
}

/** Locks the target and every active administrator in a fixed order (no deadlock), then returns the target and the count of other active administrators. */
async function lockTarget(tx: Tx, targetId: string): Promise<{ target: StaffRow; otherActiveAdmins: number }> {
  const rows = (await tx.execute(sql`
    select id, status, platform_role, managed_business_id, (deleted_at is not null) as deleted from users
     where id = ${targetId}::uuid or (platform_role = 'admin' and status = 'active') order by id for update`)).rows as StaffRow[];
  const target = rows.find((r) => r.id === targetId);
  if (!target || target.deleted || target.managed_business_id) throw new AppError('Staff account not found.', 404, 'STAFF_NOT_FOUND');
  return { target, otherActiveAdmins: rows.filter((r) => r.id !== targetId && r.platform_role === 'admin' && r.status === 'active').length };
}

function mustBeOtherPerson(actor: string, target: string) {
  if (actor === target) throw new AppError('You cannot change your own access.', 403, 'SELF_CHANGE_FORBIDDEN');
}

async function isOwnerOf(tx: Tx, userId: string, role: 'support' | 'billing' | 'admin', lock = true): Promise<boolean> {
  return (await resolveNetworkAuthority(tx, userId, role, { lock })).isOwner;
}

async function requireOwner(tx: Tx, actor: string, role: 'support' | 'billing' | 'admin') {
  if (!(await isOwnerOf(tx, actor, role))) throw new AppError('Only the verified platform owner may do this.', 403, 'OWNER_AUTHORITY_REQUIRED');
}

async function targetIsOwner(tx: Tx, targetId: string): Promise<boolean> {
  return (await tx.execute(sql`select 1 from platform_owner_designations where user_id = ${targetId}::uuid and ended_at is null`)).rows.length > 0;
}

function idOr404(id: string) {
  if (!UUID_RE.test(id)) throw new AppError('Staff account not found.', 404, 'STAFF_NOT_FOUND');
}

/** Staff directory: platform accounts only, with the active grants. Admin-only; never customers. */
platformStaffAccessRoutes.get('/', requirePlatformRole(['admin']), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const rows = (await db.execute(sql`
      select u.id, u.full_name, u.email, u.platform_role, u.status, u.last_login_at,
             exists(select 1 from platform_owner_designations d where d.user_id = u.id and d.ended_at is null) as is_owner,
             coalesce((select array_agg(g.permission order by g.permission) from platform_staff_grants g where g.user_id = u.id and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())), '{}') as permissions
        from users u where u.platform_role is not null and u.deleted_at is null and u.managed_business_id is null order by u.platform_role, u.created_at, u.id limit 200`)).rows as Record<string, unknown>[];
    await db.execute(sql`insert into audit_log(actor_user_id, action, entity_type, metadata) values (${c.get('userId')}::uuid, 'platform.staff_listed', 'platform_staff', ${JSON.stringify({ resultCount: rows.length })}::jsonb)`);
    c.header('Cache-Control', 'no-store');
    return ok(c, {
      catalogue: PLATFORM_PERMISSIONS,
      staff: rows.map((r) => ({ id: r.id, fullName: r.full_name, email: r.email, role: r.platform_role, status: r.status, lastLoginAt: r.last_login_at, isOwner: r.is_owner === true, permissions: r.permissions })),
    });
  } finally { c.executionCtx.waitUntil(close()); }
});

/** Account security history of one staff account (admin-only). */
platformStaffAccessRoutes.get('/:id/history', requirePlatformRole(['admin']), async (c) => {
  const id = c.req.param('id'); idOr404(id);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const rows = (await db.execute(sql`select action, actor_user_id, metadata, created_at from audit_log where entity_type = 'platform_staff' and entity_id = ${id}::uuid order by created_at desc, id desc limit 100`)).rows;
    c.header('Cache-Control', 'no-store');
    return ok(c, { entries: rows });
  } finally { c.executionCtx.waitUntil(close()); }
});

/** Owner only: set or remove a platform role of an existing, active account. */
platformStaffAccessRoutes.post('/:id/role', requirePlatformRole(['admin']), async (c) => {
  const id = c.req.param('id'); idOr404(id);
  const body = await parseJsonBody(c.req.raw, roleSchema);
  const actor = c.get('userId');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await db.transaction(async (tx) => {
      await requireOwner(tx, actor, c.get('platformRole'));
      mustBeOtherPerson(actor, id);
      const { target, otherActiveAdmins } = await lockTarget(tx, id);
      if (await targetIsOwner(tx, id)) throw new AppError('The platform owner cannot be changed through the console.', 403, 'OWNER_PROTECTED');
      if (target.status !== 'active') throw new AppError('Only an active account can be given or lose a platform role.', 409, 'STAFF_NOT_ACTIVE');
      if (target.platform_role === body.role) throw new AppError('The account already has this role.', 409, 'ROLE_UNCHANGED');
      if (target.platform_role === 'admin' && body.role !== 'admin' && otherActiveAdmins === 0) throw new AppError('The last active administrator cannot be removed.', 409, 'LAST_ADMIN_PROTECTED');
      await tx.execute(sql`update users set platform_role = ${body.role}, updated_at = now() where id = ${id}::uuid`);
      let grantsRevoked = 0;
      if (body.role === null) {
        grantsRevoked = (await tx.execute(sql`update platform_staff_grants set revoked_at = now(), revoked_by_user_id = ${actor}::uuid, revoke_reason = 'Platform role removed' where user_id = ${id}::uuid and revoked_at is null returning id`)).rows.length;
      }
      const sessionsRevoked = await revokeSessions(tx, id);
      await audit(tx, actor, 'platform.staff_role_changed', id, { previousRole: target.platform_role, newRole: body.role, reason: body.reason, sessionsRevoked, grantsRevoked });
      return { role: body.role, sessionsRevoked, grantsRevoked };
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally { c.executionCtx.waitUntil(close()); }
});

/** Status: suspension is open to administrators (never against an administrator or the owner); reactivation and deactivation are the owner's alone. */
platformStaffAccessRoutes.post('/:id/status', requirePlatformRole(['admin']), async (c) => {
  const id = c.req.param('id'); idOr404(id);
  const body = await parseJsonBody(c.req.raw, statusSchema);
  const actor = c.get('userId');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await db.transaction(async (tx) => {
      mustBeOtherPerson(actor, id);
      const { target, otherActiveAdmins } = await lockTarget(tx, id);
      const isOwner = await isOwnerOf(tx, actor, c.get('platformRole'));
      if (await targetIsOwner(tx, id)) throw new AppError('The platform owner cannot be changed through the console.', 403, 'OWNER_PROTECTED');
      if (!target.platform_role) throw new AppError('This account has no platform access.', 409, 'NOT_PLATFORM_STAFF');
      const suspendOnly = body.status === 'suspended';
      if (!isOwner && !(suspendOnly && target.platform_role !== 'admin')) throw new AppError('Only the verified platform owner may do this.', 403, 'OWNER_AUTHORITY_REQUIRED');
      if (target.status === body.status) throw new AppError('The account already has this status.', 409, 'STATUS_UNCHANGED');
      if (target.status === 'invited') throw new AppError('An invited account is not yet staff.', 409, 'STAFF_NOT_ACTIVE');
      if (target.platform_role === 'admin' && target.status === 'active' && body.status !== 'active' && otherActiveAdmins === 0) throw new AppError('The last active administrator cannot be removed.', 409, 'LAST_ADMIN_PROTECTED');
      await tx.execute(sql`update users set status = ${body.status}, updated_at = now() where id = ${id}::uuid`);
      const sessionsRevoked = body.status === 'active' ? 0 : await revokeSessions(tx, id);
      await audit(tx, actor, 'platform.staff_status_changed', id, { previousStatus: target.status, newStatus: body.status, reason: body.reason, sessionsRevoked });
      return { status: body.status, sessionsRevoked };
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally { c.executionCtx.waitUntil(close()); }
});

/** Emergency session revocation: administrators and the owner, never against an administrator or the owner unless the actor is the owner. */
platformStaffAccessRoutes.post('/:id/sessions/revoke', requirePlatformRole(['admin']), async (c) => {
  const id = c.req.param('id'); idOr404(id);
  const body = await parseJsonBody(c.req.raw, reasonOnly);
  const actor = c.get('userId');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await db.transaction(async (tx) => {
      mustBeOtherPerson(actor, id);
      const { target } = await lockTarget(tx, id);
      const isOwner = await isOwnerOf(tx, actor, c.get('platformRole'));
      if (await targetIsOwner(tx, id)) throw new AppError('The platform owner cannot be changed through the console.', 403, 'OWNER_PROTECTED');
      if (!target.platform_role) throw new AppError('This account has no platform access.', 409, 'NOT_PLATFORM_STAFF');
      if (!isOwner && target.platform_role === 'admin') throw new AppError('Only the verified platform owner may do this.', 403, 'OWNER_AUTHORITY_REQUIRED');
      const sessionsRevoked = await revokeSessions(tx, id);
      await audit(tx, actor, 'platform.staff_sessions_revoked', id, { reason: body.reason, sessionsRevoked });
      return { sessionsRevoked };
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally { c.executionCtx.waitUntil(close()); }
});

/** Owner only: grant a named permission to an active platform account. Never self, never to the owner row, never to an account without a platform role. */
platformStaffAccessRoutes.post('/:id/grants', requirePlatformRole(['admin']), async (c) => {
  const id = c.req.param('id'); idOr404(id);
  const body = await parseJsonBody(c.req.raw, grantSchema);
  const actor = c.get('userId');
  const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
  if (expiresAt && expiresAt.getTime() <= Date.now()) throw new AppError('The expiry must be in the future.', 400, 'VALIDATION_ERROR');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await db.transaction(async (tx) => {
      await requireOwner(tx, actor, c.get('platformRole'));
      mustBeOtherPerson(actor, id);
      const { target } = await lockTarget(tx, id);
      if (await targetIsOwner(tx, id)) throw new AppError('The platform owner cannot be changed through the console.', 403, 'OWNER_PROTECTED');
      if (target.status !== 'active' || !roleMayHoldGrant(target.platform_role as 'support' | 'billing' | 'admin' | null)) throw new AppError('Only an active platform account can hold a permission.', 409, 'STAFF_NOT_ACTIVE');
      const dup = await tx.execute(sql`select 1 from platform_staff_grants where user_id = ${id}::uuid and permission = ${body.permission} and revoked_at is null and (expires_at is null or expires_at > now())`);
      if (dup.rows.length > 0) throw new AppError('The account already holds this permission.', 409, 'GRANT_EXISTS');
      // An expired but unrevoked grant would block the unique index: close it first so the history stays complete.
      await tx.execute(sql`update platform_staff_grants set revoked_at = now(), revoked_by_user_id = ${actor}::uuid, revoke_reason = 'Expired grant closed on renewal' where user_id = ${id}::uuid and permission = ${body.permission} and revoked_at is null`);
      const row = (await tx.execute(sql`insert into platform_staff_grants(user_id, permission, reason, granted_by_user_id, expires_at) values (${id}::uuid, ${body.permission}, ${body.reason}, ${actor}::uuid, ${expiresAt ? expiresAt.toISOString() : null}) returning id`)).rows[0] as { id: string };
      await audit(tx, actor, 'platform.staff_permission_granted', id, { grantId: row.id, permission: body.permission, reason: body.reason, expiresAt: expiresAt?.toISOString() ?? null });
      return { grantId: row.id, permission: body.permission };
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally { c.executionCtx.waitUntil(close()); }
});

/** Owner only: revoke one grant. Effective on the holder's next request because grants are re-read per request. */
platformStaffAccessRoutes.post('/grants/:grantId/revoke', requirePlatformRole(['admin']), async (c) => {
  const grantId = c.req.param('grantId'); idOr404(grantId);
  const body = await parseJsonBody(c.req.raw, reasonOnly);
  const actor = c.get('userId');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await db.transaction(async (tx) => {
      await requireOwner(tx, actor, c.get('platformRole'));
      const g = (await tx.execute(sql`select id, user_id, permission, revoked_at from platform_staff_grants where id = ${grantId}::uuid for update`)).rows[0] as { id: string; user_id: string; permission: string; revoked_at: string | null } | undefined;
      if (!g) throw new AppError('Grant not found.', 404, 'GRANT_NOT_FOUND');
      if (g.revoked_at) throw new AppError('The grant is already revoked.', 409, 'GRANT_REVOKED');
      await tx.execute(sql`update platform_staff_grants set revoked_at = now(), revoked_by_user_id = ${actor}::uuid, revoke_reason = ${body.reason} where id = ${grantId}::uuid`);
      await audit(tx, actor, 'platform.staff_permission_revoked', g.user_id, { grantId, permission: g.permission, reason: body.reason });
      return { grantId, revoked: true };
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally { c.executionCtx.waitUntil(close()); }
});

/**
 * PCC-OD04-D: staff invitations. An invitation is issued ONLY by the verified platform owner, binds one email to one explicit role (support or billing:
 * never admin, never the owner designation, so an invitation can never create an owner) and lives at most 72 hours. Only the SHA-256 hash of the single-use
 * token is stored; the raw token is returned once to the owner and ALSO emailed to the invited address (CL-03, staff-invitation-email.ts; delivery failure never blocks the invitation). Acceptance needs an
 * authenticated, active account whose VERIFIED email equals the invited email; every refusal for a bad token is the same generic 404. Revocation is the
 * owner's. Everything is audited; rows are never deleted.
 */
const invitationSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  role: z.enum(['support', 'billing']),
  reason,
  ttlHours: z.number().int().min(1).max(72).optional(),
}).strict();
const acceptSchema = z.object({ token: z.string().trim().regex(/^psi_[A-Za-z0-9_-]{43}$/) }).strict();

function newInvitationToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `psi_${btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function auditInvitation(tx: Tx, actor: string, action: string, invitationId: string, metadata: Record<string, unknown>) {
  await tx.execute(sql`insert into audit_log(actor_user_id, action, entity_type, entity_id, metadata) values (${actor}::uuid, ${action}, 'platform_staff_invitation', ${invitationId}::uuid, ${JSON.stringify(metadata)}::jsonb)`);
}
const invalidInvitation = () => new AppError('This invitation is not valid.', 404, 'INVITATION_INVALID');

/** Admin-only list. Never returns a token or its hash. */
platformStaffAccessRoutes.get('/invitations', requirePlatformRole(['admin']), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const rows = (await db.execute(sql`
      select id, email, role, reason, invited_by_user_id, created_at, expires_at, accepted_at, revoked_at,
             case when accepted_at is not null then 'accepted' when revoked_at is not null then 'revoked' when expires_at <= now() then 'expired' else 'pending' end as state
        from platform_staff_invitations order by created_at desc, id desc limit 200`)).rows as Record<string, unknown>[];
    c.header('Cache-Control', 'no-store');
    return ok(c, { invitations: rows.map((r) => ({ id: r.id, email: r.email, role: r.role, reason: r.reason, invitedByUserId: r.invited_by_user_id, createdAt: r.created_at, expiresAt: r.expires_at, acceptedAt: r.accepted_at, revokedAt: r.revoked_at, state: r.state })) });
  } finally { c.executionCtx.waitUntil(close()); }
});

/** Owner only: issue an invitation. The raw token is in this response and nowhere else, ever. */
platformStaffAccessRoutes.post('/invitations', requirePlatformRole(['admin']), async (c) => {
  const body = await parseJsonBody(c.req.raw, invitationSchema);
  const actor = c.get('userId');
  const token = newInvitationToken();
  const tokenHash = await sha256Hex(token);
  const ttl = body.ttlHours ?? 72;
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await db.transaction(async (tx) => {
      await requireOwner(tx, actor, c.get('platformRole'));
      const holder = (await tx.execute(sql`select 1 from users where lower(email) = ${body.email} and platform_role is not null and deleted_at is null`)).rows.length > 0;
      if (holder) throw new AppError('This person already has platform access.', 409, 'ALREADY_STAFF');
      // An expired, unanswered invitation would block the one-pending-per-email index: close it first so the history stays complete.
      await tx.execute(sql`update platform_staff_invitations set revoked_at = now(), revoked_by_user_id = ${actor}::uuid, revoke_reason = 'Expired invitation closed on re-issue' where email = ${body.email} and accepted_at is null and revoked_at is null and expires_at <= now()`);
      const pending = (await tx.execute(sql`select 1 from platform_staff_invitations where email = ${body.email} and accepted_at is null and revoked_at is null`)).rows.length > 0;
      if (pending) throw new AppError('A pending invitation already exists for this email. Revoke it first.', 409, 'INVITATION_PENDING');
      const row = (await tx.execute(sql`insert into platform_staff_invitations(email, role, token_hash, reason, invited_by_user_id, expires_at)
        values (${body.email}, ${body.role}, ${tokenHash}, ${body.reason}, ${actor}::uuid, now() + (${ttl} * interval '1 hour')) returning id, expires_at`)).rows[0] as { id: string; expires_at: string };
      await auditInvitation(tx, actor, 'platform.staff_invitation_issued', row.id, { role: body.role, ttlHours: ttl, reason: body.reason });
      return { id: row.id, role: body.role, expiresAt: row.expires_at, token };
    });
    // CL-03: deliver the link by email AFTER the invitation is committed. A delivery failure never undoes or blocks the invitation: the token is still returned once.
    const delivery = await deliverStaffInvitationEmail(c.env, { to: body.email, role: result.role, token: result.token, expiresAt: String(result.expiresAt) });
    await db.execute(sql`insert into audit_log(actor_user_id, action, entity_type, entity_id, metadata) values (${actor}::uuid, ${'platform.staff_invitation_email_' + delivery.status}, 'platform_staff_invitation', ${result.id}::uuid, ${JSON.stringify({ attempts: delivery.attempts })}::jsonb)`);
    c.header('Cache-Control', 'no-store');
    return ok(c, { ...result, delivery }, 201);
  } finally { c.executionCtx.waitUntil(close()); }
});

/** Owner only: revoke a pending invitation. A revoked token can never be accepted. */
platformStaffAccessRoutes.post('/invitations/:invitationId/revoke', requirePlatformRole(['admin']), async (c) => {
  const invitationId = c.req.param('invitationId'); idOr404(invitationId);
  const body = await parseJsonBody(c.req.raw, reasonOnly);
  const actor = c.get('userId');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await db.transaction(async (tx) => {
      await requireOwner(tx, actor, c.get('platformRole'));
      const inv = (await tx.execute(sql`select id, accepted_at, revoked_at from platform_staff_invitations where id = ${invitationId}::uuid for update`)).rows[0] as { id: string; accepted_at: string | null; revoked_at: string | null } | undefined;
      if (!inv) throw new AppError('Invitation not found.', 404, 'INVITATION_NOT_FOUND');
      if (inv.accepted_at) throw new AppError('The invitation was already accepted.', 409, 'INVITATION_ACCEPTED');
      if (inv.revoked_at) throw new AppError('The invitation is already revoked.', 409, 'INVITATION_REVOKED');
      await tx.execute(sql`update platform_staff_invitations set revoked_at = now(), revoked_by_user_id = ${actor}::uuid, revoke_reason = ${body.reason} where id = ${invitationId}::uuid`);
      await auditInvitation(tx, actor, 'platform.staff_invitation_revoked', invitationId, { reason: body.reason });
      return { id: invitationId, revoked: true };
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally { c.executionCtx.waitUntil(close()); }
});

/**
 * Accept an invitation. Any authenticated account may TRY; it succeeds only for an active, non-business, non-staff account whose verified email equals the
 * invited email. Unknown, used, revoked, expired and mismatched invitations all answer the same generic 404 (no oracle).
 */
platformStaffAccessRoutes.post('/invitations/accept', async (c) => {
  const body = await parseJsonBody(c.req.raw, acceptSchema);
  const actor = c.get('userId');
  const tokenHash = await sha256Hex(body.token);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await db.transaction(async (tx) => {
      const inv = (await tx.execute(sql`select id, email, role from platform_staff_invitations where token_hash = ${tokenHash} and accepted_at is null and revoked_at is null and expires_at > now() for update`)).rows[0] as { id: string; email: string; role: 'support' | 'billing' } | undefined;
      if (!inv) throw invalidInvitation();
      const me = (await tx.execute(sql`select id, status, platform_role, managed_business_id, lower(email) as email, email_verified_at is not null as verified, (deleted_at is not null) as deleted from users where id = ${actor}::uuid for update`)).rows[0] as
        { id: string; status: string; platform_role: string | null; managed_business_id: string | null; email: string | null; verified: boolean; deleted: boolean } | undefined;
      if (!me || me.deleted || me.status !== 'active' || !me.verified || me.email !== inv.email || me.managed_business_id) throw invalidInvitation();
      if (me.platform_role) throw new AppError('This account already has platform access.', 409, 'ALREADY_STAFF');
      await tx.execute(sql`update users set platform_role = ${inv.role}, updated_at = now() where id = ${actor}::uuid`);
      await tx.execute(sql`update platform_staff_invitations set accepted_at = now(), accepted_by_user_id = ${actor}::uuid where id = ${inv.id}::uuid`);
      await auditInvitation(tx, actor, 'platform.staff_invitation_accepted', inv.id, { role: inv.role });
      await audit(tx, actor, 'platform.staff_role_changed', actor, { previousRole: null, newRole: inv.role, via: 'invitation', invitationId: inv.id });
      return { role: inv.role };
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally { c.executionCtx.waitUntil(close()); }
});
