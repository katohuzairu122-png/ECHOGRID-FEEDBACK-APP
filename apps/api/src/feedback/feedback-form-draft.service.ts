import { and, eq } from 'drizzle-orm';
import type { FeedbackFormDraftInput } from '@echo-grid-feedback/shared-types';
import type { Db } from '../db/client';
import { feedbackFormDrafts } from '../db/schema/feedback-form-drafts';

export interface FeedbackFormDraftDto extends FeedbackFormDraftInput { updatedAt: string }

/** GUIDED-UX-01E: the caller's own work-in-progress copy of a new feedback form. Never touches the live form tables and holds no customer data. */
export class FeedbackFormDraftService {
  constructor(private readonly db: Db) {}

  async get(businessId: string, userId: string): Promise<FeedbackFormDraftDto | null> {
    const [row] = await this.db.select().from(feedbackFormDrafts)
      .where(and(eq(feedbackFormDrafts.businessId, businessId), eq(feedbackFormDrafts.userId, userId))).limit(1);
    if (!row) return null;
    return { name: row.name, questions: row.questions as FeedbackFormDraftInput['questions'], updatedAt: row.updatedAt.toISOString() };
  }

  async save(businessId: string, userId: string, draft: FeedbackFormDraftInput): Promise<{ updatedAt: string }> {
    const updatedAt = new Date();
    await this.db.insert(feedbackFormDrafts)
      .values({ businessId, userId, name: draft.name, questions: draft.questions, updatedAt })
      .onConflictDoUpdate({ target: [feedbackFormDrafts.businessId, feedbackFormDrafts.userId], set: { name: draft.name, questions: draft.questions, updatedAt } });
    return { updatedAt: updatedAt.toISOString() };
  }

  async discard(businessId: string, userId: string): Promise<void> {
    await this.db.delete(feedbackFormDrafts)
      .where(and(eq(feedbackFormDrafts.businessId, businessId), eq(feedbackFormDrafts.userId, userId)));
  }
}
