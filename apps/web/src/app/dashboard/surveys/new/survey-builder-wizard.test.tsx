import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { SURVEY_FORMAT_IDS } from '@echo-grid-feedback/shared-types';
import { SurveyBuilderWizard } from './survey-builder-wizard';
import { SurveysSectionsNav } from '../sections-nav';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard/surveys/responses', useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/actions/business-surveys', () => ({ saveSurveyAction: vi.fn() }));

const next = () => fireEvent.click(screen.getByTestId('wz-next'));

describe('SURVEY-01 creator journey', () => {
  it('starts at the format gallery with all seven formats, each a radio card', () => {
    renderWithIntl(<SurveyBuilderWizard branches={[]} templateId={null} initial={null} canManage />);
    const gallery = screen.getByTestId('format-gallery');
    expect(within(gallery).getAllByRole('radio')).toHaveLength(7);
    for (const id of SURVEY_FORMAT_IDS) expect(screen.getByTestId(`format-${id}`)).toBeInTheDocument();
  });

  it('cannot leave the gallery without a format, then walks format → details → questions → preview', () => {
    renderWithIntl(<SurveyBuilderWizard branches={[]} templateId={null} initial={null} canManage />);
    next();
    expect(screen.getByTestId('wz-step-issues')).toHaveTextContent('Choose a survey format.');
    fireEvent.click(screen.getByTestId('format-yes_no'));
    next();
    fireEvent.change(screen.getByTestId('wz-name'), { target: { value: 'Visit' } });
    fireEvent.change(screen.getByTestId('wz-title'), { target: { value: 'Your visit' } });
    next();
    // Questions step: the Yes / No editor, with the seeded labels.
    expect(screen.getByTestId('format-editor')).toHaveAttribute('data-format', 'yes_no');
    fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: 'Would you recommend us?' } });
    next(); next(); next();
    expect(screen.getByTestId('format-preview')).toBeInTheDocument();
    expect(screen.getByText('Would you recommend us?')).toBeInTheDocument();
    expect(screen.getAllByRole('radio').map((r) => (r.parentElement?.textContent ?? '').trim())).toEqual(expect.arrayContaining(['Yes', 'No']));
  });

  it('keeps the free-form builder for starter templates (no format step)', () => {
    renderWithIntl(<SurveyBuilderWizard branches={[]} templateId="nope" initial={null} canManage />);
    expect(screen.queryByTestId('format-gallery')).toBeNull();
    expect(screen.getByTestId('wz-name')).toBeInTheDocument();
  });

  it('offers no editor without the manage permission', () => {
    renderWithIntl(<SurveyBuilderWizard branches={[]} templateId={null} initial={null} canManage={false} />);
    expect(screen.queryByTestId('format-gallery')).toBeNull();
  });
});

describe('SURVEY-01 navigation', () => {
  it('has exactly four views and keeps Responses inside Insights', () => {
    renderWithIntl(<SurveysSectionsNav />);
    const primary = within(screen.getByRole('navigation')).getAllByRole('link').slice(0, 4).map((a) => a.textContent);
    expect(primary).toEqual(['Overview', 'Create survey', 'My Surveys', 'Insights']);
    expect(screen.getByRole('link', { name: 'Insights' })).toHaveAttribute('aria-current', 'page');
    expect(within(screen.getByTestId('surveys-secondary-nav')).getByRole('link', { name: 'Responses' })).toHaveAttribute('aria-current', 'page');
  });
});
