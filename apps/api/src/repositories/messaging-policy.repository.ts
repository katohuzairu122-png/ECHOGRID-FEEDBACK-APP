import { eq, sql } from 'drizzle-orm';
import { platformMessagingPolicy } from '../db/schema';
import { BaseRepository } from './base.repository';
import { DEFAULT_MESSAGING_POLICY, type MessagingPolicy } from '../messaging/messaging-policy';

export type MessagingPolicyRecord = MessagingPolicy & { version: number; updatedAt: Date | null; updatedBy: string | null; isDefault: boolean };

/** MSG-A8: the singleton platform policy. A missing row means the code default (30 per staff identity per hour, no business ceiling). */
export class MessagingPolicyRepository extends BaseRepository {
  async get(): Promise<MessagingPolicyRecord> {
    // Migration 0133 is applied only on the Owner's instruction. Until the table exists the code default applies (no aborted transaction, no 500).
    const exists = await this.db.execute(sql`SELECT to_regclass('public.platform_messaging_policy') IS NOT NULL AS present`);
    const present = (exists.rows as { present: boolean }[])[0]?.present === true;
    if (!present) return { ...DEFAULT_MESSAGING_POLICY, version: 0, updatedAt: null, updatedBy: null, isDefault: true };
    const [row] = await this.db.select().from(platformMessagingPolicy).where(eq(platformMessagingPolicy.id, 1));
    if (!row) return { ...DEFAULT_MESSAGING_POLICY, version: 0, updatedAt: null, updatedBy: null, isDefault: true };
    return {
      newConversationsPerStaffPerHour: row.newConversationsPerStaffPerHour,
      newConversationsPerBusinessPerHour: row.newConversationsPerBusinessPerHour,
      version: row.version,
      updatedAt: row.updatedAt,
      updatedBy: row.updatedBy,
      isDefault: false,
    };
  }

  /** Single-statement upsert; the version increments on every change so a stale console form can be detected by the caller. */
  async upsert(policy: MessagingPolicy, updatedBy: string): Promise<MessagingPolicyRecord> {
    await this.db
      .insert(platformMessagingPolicy)
      .values({ id: 1, ...policy, updatedBy, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: platformMessagingPolicy.id,
        set: { ...policy, version: sql`${platformMessagingPolicy.version} + 1`, updatedBy, updatedAt: new Date() },
      });
    return this.get();
  }
}
