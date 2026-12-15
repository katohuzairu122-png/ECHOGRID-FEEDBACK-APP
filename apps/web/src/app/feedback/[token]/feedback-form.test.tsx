import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import esFeedback from '../../../../messages/es/feedback.json';
import esLegal from '../../../../messages/es/legal.json';
import esLoyalty from '../../../../messages/es/loyalty.json';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from '@/test-utils';
import { FeedbackForm } from './feedback-form';
import { submitFeedbackAction, generateFollowUpQuestionAction } from '@/lib/actions/qr-feedback';

const { navigateMock } = vi.hoisted(() => ({ navigateMock: vi.fn() }));

vi.mock('@/lib/browser-navigation', () => ({
  navigateWithCommittedCookies: navigateMock,
}));

// Server Actions can't actually run against a server inside a jsdom unit
// test -- mocked at the module boundary so FeedbackForm's OWN logic (the
// two-step gating, hidden-field carry-forward, Skip vs Submit) is what's
// under test, not the network. Real end-to-end behavior is covered instead
// by browser-driven E2E specs.
vi.mock('@/lib/actions/qr-feedback', () => ({
  submitFeedbackAction: vi.fn(),
  generateFollowUpQuestionAction: vi.fn(),
}));

describe('FeedbackForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('step 1 submits the rating and asks for a follow-up question, not the real submission', async () => {
    const user = userEvent.setup();
    vi.mocked(generateFollowUpQuestionAction).mockResolvedValue({
      ready: true,
      question: 'What made this great?',
      rating: 5,
      comment: 'Loved it',
    });

    renderWithIntl(<FeedbackForm token="tok123" branchName="Downtown" businessName="Echo Grid" submissionKey={crypto.randomUUID()} />);

    await user.click(screen.getByRole('radio', { name: 'Other' }));
    await user.click(screen.getByRole('radio', { name: '5 of 5' }));
    await user.type(screen.getByLabelText('Comments (optional)'), 'Loved it');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(generateFollowUpQuestionAction).toHaveBeenCalled());
    expect(submitFeedbackAction).not.toHaveBeenCalled();
  });

  it('step 2 shows the AI question with Skip and Submit when one comes back', async () => {
    const user = userEvent.setup();
    vi.mocked(generateFollowUpQuestionAction).mockResolvedValue({
      ready: true,
      question: 'What made this great?',
      rating: 5,
    });
    vi.mocked(submitFeedbackAction).mockResolvedValue({ success: true });

    renderWithIntl(<FeedbackForm token="tok123" branchName="Downtown" businessName="Echo Grid" submissionKey={crypto.randomUUID()} />);

    await user.click(screen.getByRole('radio', { name: 'Compliment' }));
    await user.click(screen.getByRole('radio', { name: '5 of 5' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('What made this great?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Skip' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit feedback' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Submit feedback' }));
    await waitFor(() => expect(submitFeedbackAction).toHaveBeenCalled());
  });

  it('step 2 shows only Submit when no question comes back (AI call failed/rate-limited)', async () => {
    const user = userEvent.setup();
    vi.mocked(generateFollowUpQuestionAction).mockResolvedValue({
      ready: true,
      question: undefined,
      rating: 4,
    });
    vi.mocked(submitFeedbackAction).mockResolvedValue({ success: true });

    renderWithIntl(<FeedbackForm token="tok123" branchName="Downtown" businessName="Echo Grid" submissionKey={crypto.randomUUID()} />);

    await user.click(screen.getByRole('radio', { name: 'Suggestion' }));
    await user.click(screen.getByRole('radio', { name: '4 of 5' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Submit feedback' })).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument();
  });

  it('shows feedback confirmation without navigating into loyalty enrollment', async () => {
    const user = userEvent.setup();
    vi.mocked(generateFollowUpQuestionAction).mockResolvedValue({
      ready: true,
      question: undefined,
      rating: 5,
    });
    vi.mocked(submitFeedbackAction).mockResolvedValue({ success: true });

    renderWithIntl(<FeedbackForm token="tok123" branchName="Downtown" businessName="Echo Grid" submissionKey={crypto.randomUUID()} />);

    await user.click(screen.getByRole('radio', { name: 'Compliment' }));
    await user.click(screen.getByRole('radio', { name: '5 of 5' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: 'Submit feedback' }));

    expect(await screen.findByText('Thank you!')).toBeInTheDocument();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('requires an explanation for a complaint and offers optional suggestion and advice fields', async () => {
    const user = userEvent.setup();
    renderWithIntl(<FeedbackForm token="tok123" branchName="Downtown" businessName="Echo Grid" submissionKey={crypto.randomUUID()} />);

    await user.click(screen.getByRole('radio', { name: 'Complaint' }));

    expect(screen.getByLabelText('What went wrong?')).toBeRequired();
    expect(screen.getByLabelText('How could we improve? (optional)')).not.toBeRequired();
    expect(screen.getByLabelText('Any other advice? (optional)')).not.toBeRequired();
  });

  it('needs only a star rating to continue: no type, no comment', async () => {
    const user = userEvent.setup();
    const { container } = renderWithIntl(<FeedbackForm token="tok123" branchName="Downtown" businessName="Echo Grid" submissionKey={crypto.randomUUID()} />);
    const form = container.querySelector('form') as HTMLFormElement;

    expect(form.checkValidity()).toBe(false); // no rating yet
    for (const radio of screen.getAllByRole('radio').filter((r) => (r as HTMLInputElement).name === 'feedbackType')) {
      expect(radio).not.toBeRequired();
    }
    expect(screen.getByLabelText('Comments (optional)')).not.toBeRequired();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '5 of 5' }));
    expect(form.checkValidity()).toBe(true); // rating alone is enough
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });

  it('offers the four types as single-choice chips and lets the customer change their pick', async () => {
    const user = userEvent.setup();
    renderWithIntl(<FeedbackForm token="tok123" branchName="Downtown" businessName="Echo Grid" submissionKey={crypto.randomUUID()} />);

    const compliment = screen.getByRole('radio', { name: 'Compliment' });
    const complaint = screen.getByRole('radio', { name: 'Complaint' });
    expect(screen.getByRole('radio', { name: 'Suggestion' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Other' })).toBeInTheDocument();
    await user.click(compliment);
    expect(compliment).toBeChecked();
    await user.click(complaint);
    expect(complaint).toBeChecked();
    expect(compliment).not.toBeChecked();
  });

  it('localizes built-in choices without altering business options or submitted values', async () => {
    const user = userEvent.setup();
    vi.mocked(generateFollowUpQuestionAction).mockResolvedValue({ ready: true, rating: 5 });
    render(
      <NextIntlClientProvider locale="es" messages={{ feedback: esFeedback, legal: esLegal, loyalty: esLoyalty }} timeZone="UTC">
        <FeedbackForm token="tok123" branchName="Downtown" businessName="Fixture" submissionKey={crypto.randomUUID()} feedbackForm={{
          formId: 'form-fixture', versionId: 'v1', version: 1, name: 'Fixture',
          questions: [
            { id: 'a', key: 'would_return', position: 0, label: 'Would return?', type: 'boolean', required: true, options: null },
            { id: 'b', key: 'kind', position: 1, label: 'Kind?', type: 'single_choice', required: false, options: ['Owner-authored option'] },
          ],
        }} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole('radiogroup', { name: esFeedback.formBuilder.types.rating })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '5 de 5' })).toHaveAttribute('value', '5');
    expect(screen.getByText(esLoyalty.customer.businessDashboard.programme.poweredBy)).toBeInTheDocument();
    const rating = document.querySelector<HTMLInputElement>('input[name="rating"][value="5"]');
    expect(rating).not.toBeNull();
    await user.click(rating!);
    await user.click(screen.getByRole('button', { name: esFeedback.submit.continue }));
    expect(await screen.findByRole('combobox', { name: 'Would return?' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Sí' })).toHaveValue('true');
    expect(screen.getByRole('option', { name: 'No' })).toHaveValue('false');
    expect(screen.getAllByRole('option', { name: 'Selecciona una opción' })).toHaveLength(2);
    expect(screen.getByRole('option', { name: 'Owner-authored option' })).toHaveValue('Owner-authored option');
  });

  it('keeps the extra suggestion and advice fields inside a collapsed section', () => {
    renderWithIntl(<FeedbackForm token="tok123" branchName="Downtown" businessName="Echo Grid" submissionKey={crypto.randomUUID()} />);

    const more = screen.getByText('More details (optional)').closest('details');
    expect(more).not.toBeNull();
    expect(more).not.toHaveAttribute('open');
    expect(more).toContainElement(screen.getByLabelText('How could we improve? (optional)'));
  });
});


