import { describe, expect, it } from 'vitest';
import { UnfinishedTasksService, isReminderVisible, DRAFT_EXPIRY_DAYS, type UnfinishedSource } from './unfinished-tasks.service';

const db = {} as never;
const source = (workflow: UnfinishedSource['workflow'], permissions: string[], count: number, last: string | null): UnfinishedSource => ({ workflow, permissions, count: async () => ({ count, lastEditedAt: last }) });
const sources = [
  source('survey', ['survey:view'], 2, '2026-12-20T10:00:00.000Z'),
  source('loyalty_programme', ['loyalty:view'], 1, '2026-12-25T10:00:00.000Z'),
  source('communication_campaign', ['loyalty:accounts:view', 'rewards:manage'], 3, '2026-12-22T10:00:00.000Z'),
  source('survey', ['survey:view'], 0, null),
];

describe('UnfinishedTasksService', () => {
  it('lists only the workflows the caller may already use, newest edit first, and drops empty ones', async () => {
    const all = await new UnfinishedTasksService(db, sources).list('b1', new Set(['survey:view', 'loyalty:view', 'loyalty:accounts:view', 'rewards:manage']));
    expect(all.map((t) => t.workflow)).toEqual(['loyalty_programme', 'communication_campaign', 'survey']);
  });

  it('requires every permission of a source, and shows nothing without any', async () => {
    const some = await new UnfinishedTasksService(db, sources).list('b1', new Set(['loyalty:accounts:view', 'survey:view']));
    expect(some.map((t) => t.workflow)).toEqual(['survey']);
    expect(await new UnfinishedTasksService(db, sources).list('b1', new Set())).toEqual([]);
  });

  it('exposes only the workflow, a count and a time: no names, content or ids', async () => {
    const [first] = await new UnfinishedTasksService(db, sources).list('b1', new Set(['survey:view']));
    expect(Object.keys(first!).sort()).toEqual(['count', 'lastEditedAt', 'workflow']);
  });
});

describe('isReminderVisible (GUIDED-UX-01D phase 2)', () => {
  const task = { workflow: 'survey' as const, count: 1, lastEditedAt: '2026-12-20T10:00:00.000Z' };
  const now = new Date('2026-12-26T00:00:00.000Z');
  it('is visible without a state, hidden while snoozed, visible after the snooze ends', () => {
    expect(isReminderVisible(task, undefined, now)).toBe(true);
    expect(isReminderVisible(task, { workflow: 'survey', snoozed_until: '2026-12-27T00:00:00.000Z', dismissed_at: null }, now)).toBe(false);
    expect(isReminderVisible(task, { workflow: 'survey', snoozed_until: '2026-12-25T00:00:00.000Z', dismissed_at: null }, now)).toBe(true);
  });
  it('a dismissal hides until the drafts are edited after it', () => {
    expect(isReminderVisible(task, { workflow: 'survey', snoozed_until: null, dismissed_at: '2026-12-21T00:00:00.000Z' }, now)).toBe(false);
    expect(isReminderVisible({ ...task, lastEditedAt: '2026-12-22T00:00:00.000Z' }, { workflow: 'survey', snoozed_until: null, dismissed_at: '2026-12-21T00:00:00.000Z' }, now)).toBe(true);
  });
  it('GUIDED-UX-01E D5: the reminder lapses 30 days after the last edit, with or without a stored state; an unknown edit time never expires', () => {
    expect(DRAFT_EXPIRY_DAYS).toBe(30);
    const old = { ...task, lastEditedAt: '2026-11-20T00:00:00.000Z' };
    expect(isReminderVisible(old, undefined, now)).toBe(false);
    expect(isReminderVisible({ ...task, lastEditedAt: '2026-11-27T00:00:00.000Z' }, undefined, now)).toBe(true);
    expect(isReminderVisible({ ...task, lastEditedAt: null }, undefined, now)).toBe(true);
  });
});
