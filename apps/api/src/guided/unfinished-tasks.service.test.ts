import { describe, expect, it } from 'vitest';
import { UnfinishedTasksService, type UnfinishedSource } from './unfinished-tasks.service';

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
