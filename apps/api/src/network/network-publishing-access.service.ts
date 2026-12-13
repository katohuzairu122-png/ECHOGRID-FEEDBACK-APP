import { desc, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { users } from '../db/schema/users';
import { networkPublishingDelegations } from '../db/schema/network-posts';
import { AppError } from '../lib/errors';
import { DELEGABLE_SCOPES, type DelegableScope } from '../platform/network-authority';

/** MEDIA-01-RBAC-01 Official Media Access: the Owner-only management of official publishing delegations. The caller's route has already required `network:delegate_publisher`, which only the verified owner holds. */
export type DelegationInput = { email: string; scopes: DelegableScope[]; expiresAt?: Date | null };

const REASON = /^[a-z][a-z0-9_]{2,59}$/;
const flags = (scopes: readonly DelegableScope[]) => {
  const set = new Set(scopes);
  for (const s of set) if (!(DELEGABLE_SCOPES as readonly string[]).includes(s)) throw new AppError('Unknown scope.', 422, 'DELEGATION_SCOPE_INVALID');
  // Direct publishing is meaningless without authoring (the publisher publishes the drafts they authored); the database enforces the same.
  if (set.has('publish_direct')) set.add('author');
  if (set.size === 0) throw new AppError('Choose at least one scope.', 422, 'DELEGATION_SCOPE_REQUIRED');
  return { canAuthor: set.has('author'), canPublishDirect: set.has('publish_direct'), canManageOfficial: set.has('manage_official'), canViewAudit: set.has('view_audit') };
};
const scopesOf = (r: { canAuthor: boolean; canPublishDirect: boolean; canManageOfficial: boolean; canViewAudit: boolean }): DelegableScope[] => [
  ...(r.canAuthor ? ['author' as const] : []), ...(r.canPublishDirect ? ['publish_direct' as const] : []),
  ...(r.canManageOfficial ? ['manage_official' as const] : []), ...(r.canViewAudit ? ['view_audit' as const] : []),
];

export class NetworkPublishingAccessService {
  constructor(private readonly db: Database) {}

  private present(r: typeof networkPublishingDelegations.$inferSelect, email: string | null, name: string | null) {
    const expired = r.status === 'active' && r.expiresAt !== null && r.expiresAt.getTime() <= Date.now();
    return {
      id: r.id, grantee: { userId: r.granteeUserId, email, name }, scopes: scopesOf(r), status: r.status, effectiveStatus: expired ? 'expired' : r.status,
      grantedAt: r.grantedAt.toISOString(), expiresAt: r.expiresAt?.toISOString() ?? null, suspendedAt: r.suspendedAt?.toISOString() ?? null,
      revokedAt: r.revokedAt?.toISOString() ?? null, reasonCode: r.reasonCode, auditRef: r.auditRef,
    };
  }

  async list() {
    const rows = await this.db.select({ d: networkPublishingDelegations, email: users.email, name: users.fullName })
      .from(networkPublishingDelegations).innerJoin(users, eq(users.id, networkPublishingDelegations.granteeUserId))
      .orderBy(desc(networkPublishingDelegations.grantedAt)).limit(200);
    return rows.map((r) => this.present(r.d, r.email, r.name));
  }

  async grant(ownerId: string, input: DelegationInput) {
    const f = flags(input.scopes);
    if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) throw new AppError('The expiry must be in the future.', 422, 'DELEGATION_EXPIRY_INVALID');
    const [grantee] = await this.db.select({ id: users.id, email: users.email, name: users.fullName }).from(users).where(eq(users.email, input.email.trim().toLowerCase()));
    if (!grantee) throw new AppError('No platform staff account has that e-mail address.', 404, 'DELEGATION_GRANTEE_NOT_FOUND');
    if (grantee.id === ownerId) throw new AppError('The owner already holds this authority.', 409, 'DELEGATION_SELF');
    try {
      const [row] = await this.db.insert(networkPublishingDelegations).values({ granteeUserId: grantee.id, ...f, expiresAt: input.expiresAt ?? null, grantedByUserId: ownerId, updatedByUserId: ownerId }).returning();
      return this.present(row!, grantee.email, grantee.name);
    } catch (error) {
      throw this.mapDbError(error);
    }
  }

  private mapDbError(error: unknown): unknown {
    const text = `${(error as { message?: string })?.message ?? ''} ${(error as { cause?: { message?: string } })?.cause?.message ?? ''}`;
    if (/network_publishing_delegations_open_uq/.test(text)) return new AppError('That account already has a delegation; modify or revoke it instead.', 409, 'DELEGATION_EXISTS');
    if (/at most two official publishing delegations/.test(text)) return new AppError('Two delegated publishers are already open. Revoke one before granting another.', 409, 'DELEGATION_LIMIT_REACHED');
    if (/active platform staff/.test(text)) return new AppError('The grantee must be an active platform staff account.', 422, 'DELEGATION_GRANTEE_INELIGIBLE');
    if (/verified platform owner/.test(text)) return new AppError('Only the verified platform owner can change official publishing authority.', 403, 'PLATFORM_PERMISSION_DENIED');
    return error;
  }

  private async mutate(id: string, ownerId: string, change: (current: typeof networkPublishingDelegations.$inferSelect) => Partial<typeof networkPublishingDelegations.$inferInsert>) {
    return this.db.transaction(async (tx) => {
      const [current] = await tx.select().from(networkPublishingDelegations).where(eq(networkPublishingDelegations.id, id)).for('update');
      if (!current) throw new AppError('Not found.', 404, 'DELEGATION_NOT_FOUND');
      if (current.status === 'revoked') throw new AppError('A revoked delegation is final; grant a new one.', 409, 'DELEGATION_REVOKED');
      try {
        const [row] = await tx.update(networkPublishingDelegations).set({ ...change(current), updatedByUserId: ownerId, updatedAt: sql`now()` }).where(eq(networkPublishingDelegations.id, id)).returning();
        const [u] = await tx.select({ email: users.email, name: users.fullName }).from(users).where(eq(users.id, row!.granteeUserId));
        return this.present(row!, u?.email ?? null, u?.name ?? null);
      } catch (error) {
        throw this.mapDbError(error);
      }
    });
  }

  modify(id: string, ownerId: string, input: { scopes?: DelegableScope[]; expiresAt?: Date | null }) {
    const scopeChange = input.scopes ? flags(input.scopes) : {};
    if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) throw new AppError('The expiry must be in the future.', 422, 'DELEGATION_EXPIRY_INVALID');
    return this.mutate(id, ownerId, () => ({ ...scopeChange, ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}) }));
  }

  suspend(id: string, ownerId: string, reasonCode: string | null) {
    if (reasonCode && !REASON.test(reasonCode)) throw new AppError('Invalid reason code.', 422, 'REASON_INVALID');
    return this.mutate(id, ownerId, () => ({ status: 'suspended', suspendedAt: sql`now()` as unknown as Date, reasonCode }));
  }

  resume(id: string, ownerId: string) {
    return this.mutate(id, ownerId, (c) => {
      if (c.status !== 'suspended') throw new AppError('Only a suspended delegation can be resumed.', 409, 'DELEGATION_STATE_CONFLICT');
      return { status: 'active', suspendedAt: null, reasonCode: null };
    });
  }

  revoke(id: string, ownerId: string, reasonCode: string | null) {
    if (reasonCode && !REASON.test(reasonCode)) throw new AppError('Invalid reason code.', 422, 'REASON_INVALID');
    return this.mutate(id, ownerId, () => ({ status: 'revoked', revokedAt: sql`now()` as unknown as Date, reasonCode }));
  }

  /** Recent official publishing activity (evidence rows) and the security-relevant audit trail: codes and identifiers only, never post text or credentials. */
  async activity(limit = 50) {
    const evidence = (await this.db.execute(sql`
      select e.id, e.created_at, e.authority_basis, e.delegation_id, e.screening_outcome, e.publisher_user_id, p.handle
        from network_official_publications e join network_posts p on p.id = e.post_id
       order by e.created_at desc limit ${limit}`)).rows;
    const audit = (await this.db.execute(sql`
      select id, created_at, action, actor_user_id, entity_id, metadata
        from audit_log
       where action like 'network.post\\_%' escape '\\' or action like 'network.publishing\\_%' escape '\\' or action in ('security.authorization_failed')
         and (metadata->>'path') like '%network-moderation%'
       order by created_at desc limit ${limit}`)).rows;
    return { evidence, audit };
  }
}
