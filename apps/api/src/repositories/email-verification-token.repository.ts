import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { emailVerificationTokens } from '../db/schema';
import { BaseRepository } from './base.repository';

export type NewEmailVerificationToken = typeof emailVerificationTokens.$inferInsert;

export class EmailVerificationTokenRepository extends BaseRepository {
  async findByTokenHash(tokenHash: string) {
    return this.db.query.emailVerificationTokens.findFirst({ where: eq(emailVerificationTokens.tokenHash, tokenHash) });
  }

  async issueUnlessRecent(input: NewEmailVerificationToken, windowSeconds: number) {
    return (this.db as Database).transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'email_verification_request:' + input.userId}, 0))`);
      const recent = await tx.select({ id: emailVerificationTokens.id }).from(emailVerificationTokens).where(and(
        eq(emailVerificationTokens.userId, input.userId),
        isNull(emailVerificationTokens.consumedAt),
        isNull(emailVerificationTokens.invalidatedAt),
        gt(emailVerificationTokens.expiresAt, sql`now()`),
        gt(emailVerificationTokens.createdAt, sql`now() - make_interval(secs => ${windowSeconds})`),
      )).limit(1);
      if (recent.length) return null;
      await tx.update(emailVerificationTokens).set({ invalidatedAt: new Date() }).where(and(
        eq(emailVerificationTokens.userId, input.userId),
        isNull(emailVerificationTokens.consumedAt),
        isNull(emailVerificationTokens.invalidatedAt),
      ));
      const [row] = await tx.insert(emailVerificationTokens).values(input).returning();
      if (!row) throw new Error('Insert returned no row');
      return row;
    });
  }

  async consume(id: string): Promise<boolean> {
    const now = new Date();
    const rows = await this.db.update(emailVerificationTokens).set({ consumedAt: now }).where(and(
      eq(emailVerificationTokens.id, id),
      isNull(emailVerificationTokens.consumedAt),
      isNull(emailVerificationTokens.invalidatedAt),
      gt(emailVerificationTokens.expiresAt, now),
    )).returning({ id: emailVerificationTokens.id });
    return rows.length > 0;
  }

  async invalidateById(id: string): Promise<void> {
    await this.db.update(emailVerificationTokens).set({ invalidatedAt: new Date() }).where(and(
      eq(emailVerificationTokens.id, id),
      isNull(emailVerificationTokens.consumedAt),
      isNull(emailVerificationTokens.invalidatedAt),
    ));
  }
}
