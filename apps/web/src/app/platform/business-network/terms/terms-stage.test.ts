import { describe, expect, it } from 'vitest';
import { termsStage } from './terms-stage';

const event = (eventType: 'draft_created' | 'submitted' | 'approved' | 'rejected') => ({
  id: eventType, eventType, reason: null, createdAt: '2027-01-01T00:00:00.000Z',
});

describe('B2B terms console stage (B2B-ACTIVATION-01)', () => {
  it('derives a draft stage from its review evidence and never reads approval as activation', () => {
    expect(termsStage({ state: 'draft', events: [event('draft_created')] })).toBe('draft');
    expect(termsStage({ state: 'draft', events: [event('draft_created'), event('submitted')] })).toBe('submitted');
    expect(termsStage({ state: 'draft', events: [event('draft_created'), event('submitted'), event('approved')] })).toBe('approved');
    expect(termsStage({ state: 'draft', events: [event('draft_created'), event('submitted'), event('rejected')] })).toBe('rejected');
  });
  it('keeps the stored active and retired states', () => {
    expect(termsStage({ state: 'active', events: [event('approved')] })).toBe('active');
    expect(termsStage({ state: 'retired', events: [] })).toBe('retired');
  });
});
