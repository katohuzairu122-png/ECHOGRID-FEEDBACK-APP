import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { CommunityTermsBridgeNote } from './community-terms-bridge-note';
import { legalCenterRefHref, readCommunityTermsBridge, type CommunityTermsBridge } from '@/lib/legal/community-terms-bridge';

const REF = { versionId: '11111111-1111-4111-8111-111111111111', versionNo: 3, effectiveDate: '2027-01-01' };
const community = { version: 'c-2', effectiveAt: '2027-02-03T00:00:00.000Z' };

describe('readCommunityTermsBridge (LEGAL-CENTER-01F)', () => {
  it('accepts each documented state', () => {
    expect(readCommunityTermsBridge({ state: 'no_published_terms', locale: 'en' })).toEqual({ state: 'no_published_terms', locale: 'en' });
    expect(readCommunityTermsBridge({ state: 'awaiting_community_publication', locale: 'en', legalCenter: REF })?.state).toBe('awaiting_community_publication');
    expect(readCommunityTermsBridge({ state: 'available', locale: 'en', community, legalCenter: null, match: 'not_in_legal_center' })?.state).toBe('available');
  });
  it('treats anything malformed as unknown (null), never a half state', () => {
    for (const bad of [null, 'x', {}, { state: 'available', locale: 'en' }, { state: 'available', locale: 'en', community, legalCenter: null, match: 'maybe' },
      { state: 'awaiting_community_publication', locale: 'en', legalCenter: { versionId: '../x', versionNo: 1 } }, { state: 'no_published_terms' }]) {
      expect(readCommunityTermsBridge(bad)).toBeNull();
    }
  });
  it('links only to the exact-version page of the community terms', () => {
    expect(legalCenterRefHref(REF)).toBe(`/legal/community-participation-terms/versions/${REF.versionId}`);
  });
});

describe('CommunityTermsBridgeNote', () => {
  const render = (s: CommunityTermsBridge) => renderWithIntl(<CommunityTermsBridgeNote status={s} />);
  it('says accurately that nothing is published', () => {
    render({ state: 'no_published_terms', locale: 'en' });
    expect(screen.getByTestId('community-terms-bridge')).toHaveTextContent(/not available/i);
    expect(screen.queryByRole('link')).toBeNull();
  });
  it('says a Legal Center publication does not open joining', () => {
    render({ state: 'awaiting_community_publication', locale: 'en', legalCenter: REF });
    expect(screen.getByTestId('community-terms-bridge')).toHaveTextContent(/not available/i);
    expect(screen.getByRole('link')).toHaveAttribute('href', legalCenterRefHref(REF));
  });
  it('shows an open state with identical, different and absent Legal Center text', () => {
    const { unmount } = render({ state: 'available', locale: 'en', community, legalCenter: REF, match: 'identical' });
    expect(screen.getByTestId('community-terms-bridge')).toHaveTextContent('c-2');
    expect(screen.getByRole('link')).toHaveAttribute('href', legalCenterRefHref(REF));
    unmount();
    render({ state: 'available', locale: 'en', community, legalCenter: REF, match: 'different' });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByTestId('community-terms-bridge')).toHaveTextContent(/version 3/i);
  });
  it('shows no join control of its own', () => {
    render({ state: 'available', locale: 'en', community, legalCenter: null, match: 'not_in_legal_center' });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
