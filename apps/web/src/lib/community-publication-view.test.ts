import { describe, expect, it } from 'vitest';
import { parsePublication, publicationView, reasonGroups } from './community-publication-view';

describe('community publication view', () => {
  it('parses only the documented shape', () => {
    expect(parsePublication({ outcome: 'route_to_review', reasons: ['control_off'] })).toEqual({ outcome: 'route_to_review', reasons: ['control_off'] });
    expect(parsePublication(null)).toBeNull();
    expect(parsePublication({ outcome: 'yes', reasons: [] })).toBeNull();
    expect(parsePublication({ outcome: 'publish_direct', reasons: [1] })).toBeNull();
  });
  it('groups reasons, ignoring the ordinary review path and the terms code', () => {
    expect(reasonGroups(['control_off', 'policy_inactive'])).toEqual([]);
    expect(reasonGroups(['direct_limit_reached', 'restricted_subject', 'not_verified', 'terms_not_acknowledged'])).toEqual(['content', 'standing', 'limit']);
    expect(reasonGroups(['something_new'])).toEqual(['unknown']);
  });
  it('shows "published" only when the server put the post live directly', () => {
    expect(publicationView('live', { outcome: 'publish_direct', reasons: [] })).toEqual({ kind: 'published' });
    expect(publicationView('live', null)).toEqual({ kind: 'none' });
    expect(publicationView('live', { outcome: 'route_to_review', reasons: [] })).toEqual({ kind: 'none' });
  });
  it('maps review outcomes', () => {
    expect(publicationView('awaiting_review', { outcome: 'route_to_review', reasons: ['policy_inactive'] })).toEqual({ kind: 'standard' });
    expect(publicationView('awaiting_review', { outcome: 'route_to_review', reasons: ['picture_attached'] })).toEqual({ kind: 'targeted', groups: ['content'], terms: false });
    expect(publicationView('awaiting_review', { outcome: 'route_to_review', reasons: ['terms_not_acknowledged'] })).toEqual({ kind: 'terms' });
    expect(publicationView('awaiting_review', { outcome: 'route_to_review', reasons: ['facts_unknown', 'terms_not_acknowledged'] })).toEqual({ kind: 'targeted', groups: ['unknown'], terms: true });
    expect(publicationView('draft', { outcome: 'route_to_review', reasons: ['x'] })).toEqual({ kind: 'none' });
  });
});
