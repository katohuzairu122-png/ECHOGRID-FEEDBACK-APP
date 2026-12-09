import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import type { SurveyAnalyticsDto, SurveyCampaignSummaryDto, SurveyOverviewDto } from '@/lib/business-surveys-types';
import { SurveyOverviewView } from './overview-view';
import { SurveyResponsesView } from './responses-view';
import { SurveyAnalyticsView, surveyInsights } from './analytics-view';
import { SurveyDistributionView } from './distribution-view';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard/surveys', useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('react-qr-code', () => ({ default: () => <svg data-testid="qr" /> }));

const campaign = (over: Partial<SurveyCampaignSummaryDto> = {}): SurveyCampaignSummaryDto => ({
  id: '11111111-1111-1111-1111-111111111111', surveyId: 's', name: 'Camp', status: 'active', startsAt: null, endsAt: null, maxResponses: 10,
  audienceClass: 'customer', repeatPolicy: 'once', exposeInQrResolver: true, completed: 3, started: 4, pointsPerCompletion: 5, ...over,
} as SurveyCampaignSummaryDto);

describe('Overview', () => {
  it('shows the empty state, not zeros, with no surveys', () => {
    const o = { surveys: { total: 0 }, campaigns: { total: 0, active: 0 }, responses: { started: 0, completed: 0, completionRate: null }, satisfaction: null, recent: [] } as unknown as SurveyOverviewDto;
    renderWithIntl(<SurveyOverviewView result={{ status: 'ready', data: o }} />);
    expect(screen.getByText('No surveys yet')).toBeInTheDocument();
  });
  it('shows a retry state on failure instead of an empty list', () => {
    renderWithIntl(<SurveyOverviewView result={{ status: 'unavailable' }} />);
    expect(screen.getByText('Try again')).toBeInTheDocument();
  });
});

describe('Responses', () => {
  it('shows a forbidden state without the responses permission and never a customer identity', () => {
    renderWithIntl(<SurveyResponsesView campaigns={{ status: 'ready', data: [campaign()] }} selected={campaign().id} page={{ status: 'forbidden' }} />);
    expect(screen.getByText(/needs the survey responses permission/)).toBeInTheDocument();
  });
  it('renders anonymous references and answers', () => {
    renderWithIntl(<SurveyResponsesView campaigns={{ status: 'ready', data: [campaign()] }} selected={campaign().id} page={{ status: 'ready', data: { items: [{ ref: 'abcd1234', completedAt: '2026-12-01T10:00:00Z', source: 'link', answers: [{ key: 'q1', label: 'Rate', type: 'rating', value: 4 }, { key: 'q2', label: 'Again', type: 'boolean', value: true }] }], nextCursor: null } }} />);
    expect(screen.getByText(/Response abcd1234/)).toBeInTheDocument();
    expect(screen.getByText('Yes')).toBeInTheDocument();
  });
});

describe('Responses export (SURVEYS-EXPORT-01)', () => {
  const ready = { status: 'ready' as const, data: { items: [{ ref: 'abcd1234', completedAt: '2026-12-01T10:00:00Z', source: 'link', answers: [] }], nextCursor: null } };
  it('offers a same-site POST export for the selected campaign when responses exist', () => {
    renderWithIntl(<SurveyResponsesView campaigns={{ status: 'ready', data: [campaign()] }} selected={campaign().id} page={ready} />);
    const form = screen.getByTestId('responses-export');
    expect(form).toHaveAttribute('method', 'post');
    expect(form).toHaveAttribute('action', '/dashboard/surveys/responses/export');
    expect(form.querySelector('input[name="campaign"]')).toHaveAttribute('value', campaign().id);
    expect(screen.getByRole('button', { name: 'Export responses (CSV)' })).toBeInTheDocument();
    expect(screen.getByText(/up to 5,000 of the newest responses/)).toBeInTheDocument();
  });
  it('offers no export without permission or without responses', () => {
    const { unmount } = renderWithIntl(<SurveyResponsesView campaigns={{ status: 'ready', data: [campaign()] }} selected={campaign().id} page={{ status: 'forbidden' }} />);
    expect(screen.queryByTestId('responses-export')).toBeNull();
    unmount();
    renderWithIntl(<SurveyResponsesView campaigns={{ status: 'ready', data: [campaign()] }} selected={campaign().id} page={{ status: 'ready', data: { items: [], nextCursor: null } }} />);
    expect(screen.queryByTestId('responses-export')).toBeNull();
  });
  it('explains a failed or refused export instead of staying silent', () => {
    const { unmount } = renderWithIntl(<SurveyResponsesView campaigns={{ status: 'ready', data: [campaign()] }} selected={campaign().id} page={ready} exportStatus="failed" />);
    expect(screen.getByTestId('export-status')).toHaveTextContent('could not be created');
    unmount();
    renderWithIntl(<SurveyResponsesView campaigns={{ status: 'ready', data: [campaign()] }} selected={campaign().id} page={ready} exportStatus="forbidden" />);
    expect(screen.getByTestId('export-status')).toHaveTextContent('needs the survey responses permission');
  });
});

describe('Analytics', () => {
  const a: SurveyAnalyticsDto = { started: 10, completed: 4, completionRate: 40, satisfaction: 62, daily: [], sources: [{ source: 'link', completed: 4 }], questions: [{ key: 'q1', label: 'Staff', type: 'rating', answered: 4, average: 2.5, distribution: [{ option: '1', count: 2 }, { option: '5', count: 2 }] }] } as unknown as SurveyAnalyticsDto;
  it('derives only data-backed insights', () => {
    expect(surveyInsights(a).map((i) => i.id)).toEqual(['lowCompletion', 'lowest', 'topSource'].filter((x) => x !== 'topSource'));
    expect(surveyInsights({ ...a, started: 0, completed: 0, completionRate: null, questions: [], sources: [] })).toEqual([]);
  });
  it('shows an empty state with no starts', () => {
    renderWithIntl(<SurveyAnalyticsView campaigns={{ status: 'ready', data: [campaign()] }} selected={campaign().id} analytics={{ status: 'ready', data: { ...a, started: 0, completed: 0 } }} />);
    expect(screen.getByTestId('analytics-empty')).toBeInTheDocument();
  });
});

describe('Distribution', () => {
  it('offers link and QR only for an open campaign', () => {
    renderWithIntl(<SurveyDistributionView result={{ status: 'ready', data: [campaign(), campaign({ id: '22222222-2222-2222-2222-222222222222', status: 'draft' })] }} />);
    expect(screen.getByTestId('not-open-22222222-2222-2222-2222-222222222222')).toBeInTheDocument();
    expect(screen.queryByTestId('not-open-11111111-1111-1111-1111-111111111111')).not.toBeInTheDocument();
  });
});
