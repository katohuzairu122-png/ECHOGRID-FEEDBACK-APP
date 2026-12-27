import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { feedbackFormDraftSchema } from '@echo-grid-feedback/shared-types';
import { buildDb } from '../../src/db/client';
import { FeedbackFormDraftService } from '../../src/feedback/feedback-form-draft.service';

/** GUIDED-UX-01E (real PostgreSQL, synthetic businesses): the server draft of a new feedback form is per staff member and business, never a live form. */
describe.skipIf(!process.env.DATABASE_URL)('Feedback form drafts (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client; let svc: FeedbackFormDraftService; let a: string; let b: string; let u1: string; let u2: string;
  const draft = { name: 'Lunch feedback', questions: [{ key: 'q1', label: '', type: 'single_choice' as const, required: false }] };

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    svc = new FeedbackFormDraftService(buildDb(admin) as never);
    u1 = (await admin.query("INSERT INTO users (email, password_hash, full_name, status) VALUES ($1, 'x', 'Draft One', 'active') RETURNING id", [`fd1-${run}@example.test`])).rows[0].id;
    u2 = (await admin.query("INSERT INTO users (email, password_hash, full_name, status) VALUES ($1, 'x', 'Draft Two', 'active') RETURNING id", [`fd2-${run}@example.test`])).rows[0].id;
    a = (await admin.query("INSERT INTO businesses (name, slug) VALUES ($1, $2) RETURNING id", [`Draft A ${run}`, `draft-a-${run}`])).rows[0].id;
    b = (await admin.query("INSERT INTO businesses (name, slug) VALUES ($1, $2) RETURNING id", [`Draft B ${run}`, `draft-b-${run}`])).rows[0].id;
  });
  afterAll(async () => { await admin.end(); });

  it('saves an incomplete draft, replaces it on the next save (one row) and returns it to its owner only', async () => {
    expect(await svc.get(a, u1)).toBeNull();
    await svc.save(a, u1, draft);
    await svc.save(a, u1, { ...draft, name: 'Lunch feedback v2' });
    expect((await svc.get(a, u1))?.name).toBe('Lunch feedback v2');
    expect((await admin.query('SELECT count(*)::int AS n FROM feedback_form_drafts WHERE business_id = $1 AND user_id = $2', [a, u1])).rows[0].n).toBe(1);
    expect(await svc.get(a, u2)).toBeNull(); // another staff member of the same business
    expect(await svc.get(b, u1)).toBeNull(); // the same person in another business
  });

  it('is never a live form: no form, version or question row is created, and discarding removes only the caller draft', async () => {
    const live = async () => (await admin.query('SELECT (SELECT count(*) FROM feedback_forms WHERE business_id = $1)::int AS f', [a])).rows[0].f;
    expect(await live()).toBe(0);
    await svc.save(a, u2, draft);
    await svc.discard(a, u1);
    expect(await svc.get(a, u1)).toBeNull();
    expect((await svc.get(a, u2))?.name).toBe('Lunch feedback');
    expect(await live()).toBe(0);
  });

  it('is removed with the business', async () => {
    await svc.save(b, u1, draft);
    await admin.query('DELETE FROM businesses WHERE id = $1', [b]);
    expect((await admin.query('SELECT count(*)::int AS n FROM feedback_form_drafts WHERE business_id = $1', [b])).rows[0].n).toBe(0);
  });
});

describe('feedbackFormDraftSchema', () => {
  it('accepts an incomplete draft and refuses oversize or unknown content', () => {
    expect(feedbackFormDraftSchema.safeParse({ name: '', questions: [] }).success).toBe(true);
    expect(feedbackFormDraftSchema.safeParse({ name: 'x', questions: [{ key: '', label: '', type: 'text', required: false }] }).success).toBe(true);
    expect(feedbackFormDraftSchema.safeParse({ name: 'x'.repeat(201), questions: [] }).success).toBe(false);
    expect(feedbackFormDraftSchema.safeParse({ name: 'x', questions: Array.from({ length: 51 }, () => ({ key: 'a', label: '', type: 'text', required: false })) }).success).toBe(false);
    expect(feedbackFormDraftSchema.safeParse({ name: 'x', questions: [], extra: 1 }).success).toBe(false);
    expect(feedbackFormDraftSchema.safeParse({ name: 'x', questions: [{ key: 'a', label: '', type: 'nope', required: false }] }).success).toBe(false);
  });
});
