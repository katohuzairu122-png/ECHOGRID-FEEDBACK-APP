import { describe, expect, it } from 'vitest';
import { deriveBusinessActivation, deriveCustomerActivation } from './activation';
import { EMPTY_GUIDANCE, progressFor, readGuidance, withProgress, writeGuidance } from './store';
import { TUTORIALS, findTutorial, tutorialSteps, tutorialsFor } from './tutorials';

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe('UGS-01B: business activation is derived from backend state only', () => {
  it('a business with nothing configured starts at the first step and is fresh', () => {
    const a = deriveBusinessActivation({ programmes: [], rewards: [], branchCount: 0 });
    expect(a.fresh).toBe(true);
    expect(a.complete).toBe(false);
    expect(a.currentId).toBe('programme');
    expect(a.steps.map((s) => s.state)).toEqual(['current', 'todo', 'todo', 'todo', 'todo']);
  });

  it('recognises partial configuration and resumes at the first unfinished step', () => {
    const a = deriveBusinessActivation({
      programmes: [{ type: 'LP-01', status: 'draft', config: { threshold: 10 } }],
      rewards: [{ type: 'free_item', status: 'active' }],
      branchCount: 0,
    });
    expect(a.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'current', 'todo']);
    expect(a.currentId).toBe('enrolment');
    expect(a.fresh).toBe(false);
  });

  it('an empty config is not a configured programme, and a points-only reward does not satisfy a stamp programme', () => {
    const a = deriveBusinessActivation({ programmes: [{ type: 'LP-01', status: 'draft', config: {} }], rewards: [{ type: 'points', status: 'inactive' }], branchCount: 1 });
    expect(a.steps[1]?.state).toBe('current');
    expect(a.steps[2]?.state).toBe('todo');
  });

  it('is complete only when the programme is active; retired programmes are ignored', () => {
    const base = { rewards: [{ type: 'free_item', status: 'active' }], branchCount: 1 };
    expect(deriveBusinessActivation({ ...base, programmes: [{ type: 'LP-01', status: 'active', config: { a: 1 } }] }).complete).toBe(true);
    expect(deriveBusinessActivation({ ...base, programmes: [{ type: 'LP-01', status: 'retired', config: { a: 1 } }] }).fresh).toBe(true);
    expect(deriveBusinessActivation({ ...base, programmes: [{ type: 'LP-01', status: 'draft', config: { a: 1 } }] }).complete).toBe(false);
  });

  it('every step opens an existing screen (no second form)', () => {
    for (const s of deriveBusinessActivation({ programmes: [], rewards: [], branchCount: 0 }).steps) expect(s.href).toMatch(/^\/dashboard\//);
  });
});

describe('UGS-01C: customer activation', () => {
  it('a new customer is guided to find a business; a member is never forced to repeat it', () => {
    expect(deriveCustomerActivation(0).complete).toBe(false);
    expect(deriveCustomerActivation(0).steps[0]).toMatchObject({ id: 'find', state: 'current', href: '/loyalty/join' });
    expect(deriveCustomerActivation(2).complete).toBe(true);
  });
});

describe('UGS-01A: guidance store is scoped, versioned and storage-safe', () => {
  it('keeps each account/business scope separate (no cross-tenant leakage)', () => {
    const storage = memory();
    writeGuidance('business:u1:b1:management', withProgress(EMPTY_GUIDANCE, 'business-loyalty-tour', { version: 1, status: 'completed', step: 4 }), storage);
    expect(readGuidance('business:u1:b1:management', storage).tutorials['business-loyalty-tour']?.status).toBe('completed');
    expect(readGuidance('business:u1:b2:management', storage)).toEqual(EMPTY_GUIDANCE);
    expect(readGuidance('business:u2:b1:management', storage)).toEqual(EMPTY_GUIDANCE);
  });

  it('ignores progress recorded for another tutorial version', () => {
    const s = withProgress(EMPTY_GUIDANCE, 't', { version: 1, status: 'completed', step: 0 });
    expect(progressFor(s, 't', 1)?.status).toBe('completed');
    expect(progressFor(s, 't', 2)).toBeUndefined();
  });

  it('survives corrupt or unavailable storage', () => {
    expect(readGuidance('x', { getItem: () => '{not json' })).toEqual(EMPTY_GUIDANCE);
    expect(readGuidance('x', { getItem: () => { throw new Error('blocked'); } })).toEqual(EMPTY_GUIDANCE);
    expect(() => writeGuidance('x', EMPTY_GUIDANCE, { setItem: () => { throw new Error('full'); } })).not.toThrow();
  });
});

describe('UGS-01F: the role-specific tutorial registry', () => {
  it('offers a cashier only cashier tutorials, with no programme-management content', () => {
    const list = tutorialsFor({ audience: 'cashier', permissions: ['loyalty:serve'] });
    expect(list.map((t) => t.id)).toEqual(['cashier-serve']);
    expect(list.flatMap((t) => t.steps.map((s) => s.target)).join()).not.toMatch(/programme|analytics|billing/);
  });

  it('drops tutorials and steps the viewer has no permission for', () => {
    const owner = { audience: 'management' as const, permissions: ['loyalty:accounts:view', 'rewards:manage', 'loyalty:serve', 'messages:view', 'analytics:view'] };
    const limited = { audience: 'management' as const, permissions: ['loyalty:accounts:view'] };
    const tour = findTutorial('business-loyalty-tour')!;
    expect(tutorialSteps(tour, owner)).toHaveLength(5);
    expect(tutorialSteps(tour, limited).map((s) => s.id)).toEqual(['loyalty', 'sections']);
    expect(tutorialsFor(limited).map((t) => t.id)).toEqual(['business-loyalty-tour']);
    expect(tutorialsFor({ audience: 'management', permissions: [] })).toEqual([]);
  });

  it('customers see only customer tutorials; ids and step ids are unique and versions positive', () => {
    expect(tutorialsFor({ audience: 'customer', permissions: [] }).map((t) => t.id)).toEqual(['customer-loyalty']);
    expect(new Set(TUTORIALS.map((t) => t.id)).size).toBe(TUTORIALS.length);
    for (const t of TUTORIALS) { expect(t.version).toBeGreaterThan(0); expect(new Set(t.steps.map((s) => s.id)).size).toBe(t.steps.length); }
  });
});
