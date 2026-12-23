import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { SurveysSectionsNav } from './sections-nav';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard/surveys/my' }));

describe('Surveys navigation: member campaigns link (TCSA)', () => {
  it('is absent while the campaign control is off', () => {
    renderWithIntl(<SurveysSectionsNav />);
    expect(screen.queryByRole('link', { name: 'Member campaigns' })).toBeNull();
  });
  it('appears once, in the existing secondary navigation, when the control is on', () => {
    renderWithIntl(<SurveysSectionsNav campaigns />);
    const links = screen.getAllByRole('link', { name: 'Member campaigns' });
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute('href')).toBe('/dashboard/surveys/campaigns');
  });
});
