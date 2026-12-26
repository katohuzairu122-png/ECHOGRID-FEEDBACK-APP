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
