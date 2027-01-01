import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { featureMenuFor } from '@/lib/feature-menus';
import { FeatureMenu } from './feature-menu';

let path = '/dashboard/surveys/my';
vi.mock('next/navigation', () => ({ usePathname: () => path }));
const messages = { dashboard: { surveys: { nav: { label: 'Surveys sections', overview: 'Overview', mySurveys: 'My Surveys', templates: 'Templates', distribution: 'Distribution', responses: 'Responses' } } }, loyalty: { surveyFormats: { nav: { create: 'Create survey', insights: 'Insights' } } }, common: { actions: { close: 'Close' } } };
const view = (authorized: string[]) => render(<NextIntlClientProvider locale="en" messages={messages}><FeatureMenu authorizedHrefs={authorized} /></NextIntlClientProvider>);

describe('featureMenuFor', () => {
  it('is null outside a feature and when the feature root is not authorized', () => {
    expect(featureMenuFor('/dashboard/loyalty', ['/dashboard/surveys'])).toBeNull();
    expect(featureMenuFor('/dashboard/surveys/my', ['/dashboard/loyalty'])).toBeNull();
    expect(featureMenuFor('/dashboard/surveys/my', ['/dashboard/surveys'])?.id).toBe('surveys');
    expect(featureMenuFor('/dashboard/surveysx', ['/dashboard/surveys'])).toBeNull();
  });
});

describe('FeatureMenu', () => {
  it('renders nothing for an unauthorized feature', () => {
    path = '/dashboard/surveys/my';
    const { container } = view(['/dashboard/loyalty']);
    expect(container.querySelector('[data-testid="feature-menu-button"]')).toBeNull();
  });

  it('opens the feature sections, marks the current one, and lists only that feature', () => {
    path = '/dashboard/surveys/my';
    view(['/dashboard/surveys']);
    const button = screen.getByTestId('feature-menu-button');
    expect(button.getAttribute('aria-label')).toBe('Surveys sections');
    fireEvent.click(button);
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/dashboard/surveys', '/dashboard/surveys/new', '/dashboard/surveys/templates', '/dashboard/surveys/my',
      '/dashboard/surveys/distribution', '/dashboard/surveys/analytics', '/dashboard/surveys/responses',
    ]);
    expect(links.filter((l) => l.getAttribute('aria-current') === 'page').map((l) => l.textContent)).toEqual(['My Surveys']);
  });
});

describe('FeatureMenu with server-built menus (Loyalty, Community)', () => {
  const menus = [
    { id: 'loyalty', root: '/dashboard/loyalty', label: 'Loyalty sections', entries: [{ href: '/dashboard/loyalty', label: 'Accounts' }, { href: '/dashboard/loyalty/redeem', label: 'Redeem' }] },
    { id: 'community', root: '/dashboard/community', label: 'Community sections', entries: [] },
  ];
  const withMenus = (authorized: string[]) => render(<NextIntlClientProvider locale="en" messages={messages}><FeatureMenu authorizedHrefs={authorized} menus={menus} /></NextIntlClientProvider>);

  it('shows only the entries the server supplied, with the current one marked', () => {
    path = '/dashboard/loyalty/redeem';
    withMenus(['/dashboard/loyalty']);
    const button = screen.getByTestId('feature-menu-button');
    expect(button.getAttribute('aria-label')).toBe('Loyalty sections');
    fireEvent.click(button);
    expect(screen.getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/dashboard/loyalty', '/dashboard/loyalty/redeem']);
    expect(screen.getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page').map((l) => l.textContent)).toEqual(['Redeem']);
  });

  it('is absent when the feature root is not authorized or the server supplied no entries', () => {
    path = '/dashboard/loyalty/redeem';
    const a = withMenus(['/dashboard/surveys']);
    expect(a.container.querySelector('[data-testid="feature-menu-button"]')).toBeNull();
    a.unmount();
    path = '/dashboard/community/posts';
    const b = withMenus(['/dashboard/community']);
    expect(b.container.querySelector('[data-testid="feature-menu-button"]')).toBeNull();
  });
});


describe('TPAS-07 relocated routes and active nested section', () => {
  const menus = [{ id: 'loyalty', root: '/dashboard/loyalty', label: 'Loyalty sections', excludedHrefs: ['/dashboard/loyalty/communications', '/dashboard/loyalty/scan'],
    entries: [{ href: '/dashboard/loyalty/card', label: 'Cards & Rewards', matchHrefs: ['/dashboard/loyalty/card', '/dashboard/loyalty/rewards'] }] }];
  const viewGroups = () => render(<NextIntlClientProvider locale="en" messages={messages}><FeatureMenu authorizedHrefs={['/dashboard/loyalty']} menus={menus} /></NextIntlClientProvider>);
  it('marks the Cards & Rewards group on nested reward pages', () => {
    path = '/dashboard/loyalty/rewards/r-1';
    viewGroups();
    fireEvent.click(screen.getByTestId('feature-menu-button'));
    expect(screen.getByRole('link', { name: 'Cards & Rewards' })).toHaveAttribute('aria-current', 'page');
  });
  it('does not show Loyalty sections on relocated communication or the camera workspace', () => {
    for (const href of menus[0]!.excludedHrefs) {
      path = href;
      const { container, unmount } = viewGroups();
      expect(container.querySelector('[data-testid="feature-menu-button"]')).toBeNull();
      unmount();
    }
  });
});

it('provides the desktop-visible Loyalty overview menu with distinct page URLs and the direct root selected', () => {
  path = '/dashboard/loyalty';
  const entries = [
    { href: '/dashboard/loyalty', label: 'Overview', matchHrefs: ['/dashboard/loyalty', '/dashboard/loyalty/overview'] },
    { href: '/dashboard/loyalty/programme', label: 'Programmes' },
    { href: '/dashboard/loyalty/accounts', label: 'Members' },
    { href: '/dashboard/loyalty/card', label: 'Cards & Rewards' },
    { href: '/dashboard/loyalty/purchases', label: 'Activity' },
  ];
  render(<NextIntlClientProvider locale="en" messages={messages}><FeatureMenu authorizedHrefs={['/dashboard/loyalty']} menus={[{ id: 'loyalty', root: '/dashboard/loyalty', label: 'Loyalty sections', entries }]} /></NextIntlClientProvider>);
  const button = screen.getByTestId('feature-menu-button');
  expect(button).not.toHaveClass('lg:hidden');
  fireEvent.click(button);
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(entries.map((entry) => entry.href));
  expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
});

describe('TSL-UX-B2B-R01A two-level drawer', () => {
  const menus = [{ id: 'network', root: '/dashboard/network', label: 'B2B', hierarchical: true, entries: [
    { href: '/dashboard/network', label: 'Discover', matchHrefs: ['/dashboard/network', '/dashboard/network/catalogue/discover'] },
    { href: '/dashboard/network/inquiries', label: 'Inquiries' },
  ] }];
  const workspaces = [{ href: '/dashboard', label: 'Dashboard' }, { href: '/dashboard/network', label: 'Business Network' }, { href: '/dashboard/loyalty', label: 'Loyalty' }];
  const two = () => render(<NextIntlClientProvider locale="en" messages={messages}><FeatureMenu authorizedHrefs={['/dashboard/network']} menus={menus} workspaces={workspaces} allWorkspacesLabel="All workspaces" /></NextIntlClientProvider>);

  it('opens on the contextual level with Discover highlighted and no server request', () => {
    path = '/dashboard/network/catalogue/discover';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    two();
    fireEvent.click(screen.getByTestId('feature-menu-button'));
    const current = screen.getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page').map((l) => l.textContent);
    expect(current).toEqual(['Discover']);
    expect(screen.getByTestId('feature-menu-all-workspaces')).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('shows the global workspaces from the back control and returns to the contextual list from the parent', () => {
    path = '/dashboard/network';
    two();
    fireEvent.click(screen.getByTestId('feature-menu-button'));
    fireEvent.click(screen.getByTestId('feature-menu-all-workspaces'));
    const global = screen.getByTestId('feature-menu-global');
    expect(global.querySelectorAll('a').length).toBe(2);
    expect(screen.getByTestId('feature-menu-parent').getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByTestId('feature-menu-parent'));
    expect(screen.queryByTestId('feature-menu-global')).toBeNull();
    expect(screen.getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/dashboard/network', '/dashboard/network/inquiries']);
  });

  it('is not hierarchical without the opt-in, so existing menus are unchanged', () => {
    path = '/dashboard/loyalty';
    render(<NextIntlClientProvider locale="en" messages={messages}><FeatureMenu authorizedHrefs={['/dashboard/loyalty']} menus={[{ id: 'loyalty', root: '/dashboard/loyalty', label: 'Loyalty sections', entries: [{ href: '/dashboard/loyalty', label: 'Accounts' }] }]} workspaces={workspaces} allWorkspacesLabel="All workspaces" /></NextIntlClientProvider>);
    fireEvent.click(screen.getByTestId('feature-menu-button'));
    expect(screen.queryByTestId('feature-menu-all-workspaces')).toBeNull();
  });
});
