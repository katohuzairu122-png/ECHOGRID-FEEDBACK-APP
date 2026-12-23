import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { FormatQuestionField, needsFormatField, type FormatQuestion, type FormatValue } from './format-fields';
import { FormatSummaryView } from './format-summary';
import { FormatSurveyPreview } from './survey-preview';
import { defaultFormatConfig, summarizeAnswers } from '@echo-grid-feedback/shared-types';

const base = { id: 'q1', label: 'Question', required: true } as const;
const Host = ({ question, onValue }: { question: FormatQuestion; onValue?: (v: FormatValue) => void }) => {
  const [value, setValue] = useState<FormatValue>(undefined);
  return <FormatQuestionField question={question} value={value} onChange={(v) => { setValue(v); onValue?.(v); }} tag={null} />;
};

describe('format controls', () => {
  it('routes only the formats that need a dedicated control', () => {
    expect(needsFormatField({ ...base, type: 'rating', options: null, validation: null })).toBe(true);
    expect(needsFormatField({ ...base, type: 'ranking', options: ['a', 'b'], validation: null })).toBe(true);
    expect(needsFormatField({ ...base, type: 'single_choice', options: ['a', 'b'], validation: { symbols: ['x', 'y'] } })).toBe(true);
    expect(needsFormatField({ ...base, type: 'single_choice', options: ['a', 'b'], validation: null })).toBe(false);
    expect(needsFormatField({ ...base, type: 'multi_choice', options: ['a', 'b'], validation: { maxSelections: 1 } })).toBe(true);
    expect(needsFormatField({ ...base, type: 'textarea', options: null, validation: null })).toBe(false);
  });

  it('rating scale: labelled points as radios, end labels shown, answer is the number', () => {
    const onValue = vi.fn();
    renderWithIntl(<Host onValue={onValue} question={{ ...base, type: 'rating', options: null, validation: { min: 1, max: 5, step: 1, lowLabel: 'Poor', highLabel: 'Great' } }} />);
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect(screen.getByText('Poor')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '4 of 5' }));
    expect(onValue).toHaveBeenLastCalledWith(4);
  });

  it('rating scale honours the step', () => {
    renderWithIntl(<Host question={{ ...base, type: 'rating', options: null, validation: { min: 0, max: 10, step: 5 } }} />);
    expect(screen.getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual(['0 of 10', '5 of 10', '10 of 10']);
  });

  it('visual reaction: every picture has its text label visible, answer is the label', () => {
    const onValue = vi.fn();
    renderWithIntl(<Host onValue={onValue} question={{ ...base, type: 'single_choice', options: ['Sad', 'Happy'], validation: { symbols: ['😞', '🙂'] } }} />);
    expect(screen.getByText('Happy')).toBeVisible();
    fireEvent.click(screen.getByLabelText(/Happy/));
    expect(onValue).toHaveBeenLastCalledWith('Happy');
  });

  it('checklist disables, but keeps visible, the other options at the maximum', () => {
    renderWithIntl(<Host question={{ ...base, type: 'multi_choice', options: ['A', 'B', 'C'], validation: { minSelections: 1, maxSelections: 2 } }} />);
    fireEvent.click(screen.getByLabelText('A'));
    fireEvent.click(screen.getByLabelText('B'));
    expect(screen.getByLabelText('C')).toBeDisabled();
    expect(screen.getByLabelText('C')).toBeVisible();
    expect(screen.getByText('2 of 2 selected')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('A'));
    expect(screen.getByLabelText('C')).not.toBeDisabled();
  });

  it('ranking: reordering never submits; only confirming does, and a later move withdraws the confirmation', () => {
    const onValue = vi.fn();
    renderWithIntl(<Host onValue={onValue} question={{ ...base, type: 'ranking', options: ['Price', 'Quality', 'Speed'], validation: { topLabel: 'Most important' } }} />);
    expect(onValue).not.toHaveBeenCalled();
    expect(screen.getByText('Use the arrows, or confirm the order shown.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Move Speed up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Speed up' }));
    expect(onValue).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Move Speed up' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Use this order' }));
    expect(onValue).toHaveBeenLastCalledWith(['Speed', 'Price', 'Quality']);
    expect(screen.getByText('Order saved')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Move Quality up' }));
    expect(onValue).toHaveBeenLastCalledWith(undefined);
    expect(screen.getByText('Use the arrows, or confirm the order shown.')).toBeInTheDocument();
  });

  it('partial ranking sends only the top N and labels the rest as not counted', () => {
    const onValue = vi.fn();
    renderWithIntl(<Host onValue={onValue} question={{ ...base, type: 'ranking', options: ['A', 'B', 'C', 'D'], validation: { maxRanked: 2 } }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use this order' }));
    expect(onValue).toHaveBeenLastCalledWith(['A', 'B']);
    expect(screen.getByText('Only your top 2 are counted.')).toBeInTheDocument();
  });
});

describe('live preview', () => {
  it('renders the real controls for a format configuration and blocks an invalid one', () => {
    const cfg = defaultFormatConfig('rating_scale');
    cfg.questions[0] = { ...cfg.questions[0]!, text: 'How was it?' } as never;
    const { unmount } = renderWithIntl(<FormatSurveyPreview format="rating_scale" config={cfg} title="Visit" description="" />);
    expect(screen.getByText('How was it?')).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    unmount();
    renderWithIntl(<FormatSurveyPreview format="rating_scale" config={defaultFormatConfig('rating_scale')} title="" description="" />);
    expect(screen.getByTestId('format-preview-blocked')).toBeInTheDocument();
  });
});

describe('analytics summaries', () => {
  const q = (type: 'rating' | 'ranking' | 'single_choice' | 'multi_choice' | 'textarea', options: string[] | null, validation: Record<string, unknown> | null) => ({ key: 'q1', label: 'L', type, options, validation });
  it('says there are no answers instead of showing zero figures', () => {
    renderWithIntl(<FormatSummaryView label="L" summary={summarizeAnswers(q('rating', null, { min: 1, max: 5 }), [])} />);
    expect(screen.getByTestId('summary-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('summary-mean')).toBeNull();
  });
  it('shows mean, median and the sample size of a rating', () => {
    renderWithIntl(<FormatSummaryView label="L" summary={summarizeAnswers(q('rating', null, { min: 1, max: 5 }), [{ value: 5 }, { value: 4 }, { value: 3 }])} />);
    expect(screen.getByTestId('summary-mean')).toHaveTextContent('4');
    expect(screen.getByTestId('summary-median')).toHaveTextContent('4');
  });
  it('explains the ranking method and names the top end', () => {
    renderWithIntl(<FormatSummaryView label="L" summary={summarizeAnswers(q('ranking', ['A', 'B'], { topLabel: 'Best' }), [{ value: ['A', 'B'] }, { value: ['B', 'A'] }])} />);
    expect(screen.getByTestId('summary-rank-method')).toHaveTextContent('mean rank over 2 rankings');
    expect(screen.getByTestId('summary-rank-method')).toHaveTextContent('"Best"');
  });
  it('flags a checklist percentage basis and lists open-ended text', () => {
    const { unmount } = renderWithIntl(<FormatSummaryView label="L" summary={summarizeAnswers(q('multi_choice', ['A', 'B'], null), [{ value: ['A', 'B'] }, { value: ['A'] }])} />);
    expect(screen.getByText(/more than 100%/)).toBeInTheDocument();
    unmount();
    renderWithIntl(<FormatSummaryView label="L" summary={summarizeAnswers(q('textarea', null, null), [{ value: 'More seats', at: '2026-01-01T00:00:00Z' }], { includeText: true })} />);
    expect(within(screen.getByTestId('summary-texts')).getByText(/More seats/)).toBeInTheDocument();
  });
  it('shows no respondent text in the aggregate view, only the count and a pointer to Responses', () => {
    renderWithIntl(<FormatSummaryView label="L" summary={summarizeAnswers(q('textarea', null, null), [{ value: 'Private words' }])} />);
    expect(screen.queryByText(/Private words/)).toBeNull();
    expect(screen.getByTestId('summary-text-redacted')).toHaveTextContent('Answers: 1.');
  });
});
