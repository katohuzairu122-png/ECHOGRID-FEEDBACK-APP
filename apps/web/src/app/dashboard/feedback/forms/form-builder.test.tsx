import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import arabic from '../../../../../messages/ar/feedback.json';
import arabicDashboard from '../../../../../messages/ar/dashboard.json';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { FormBuilder } from './form-builder';

const actions = vi.hoisted(() => ({ create: vi.fn(), version: vi.fn(), saveDraft: vi.fn(), discardDraft: vi.fn() }));
vi.mock('@/lib/actions/feedback-forms', () => ({
  createFeedbackFormAction: actions.create,
  createFeedbackFormVersionAction: actions.version,
  saveFeedbackFormDraftAction: actions.saveDraft,
  discardFeedbackFormDraftAction: actions.discardDraft,
}));

describe('feedback form quick setup', () => {
  beforeEach(() => { vi.clearAllMocks(); actions.create.mockResolvedValue({ ok: true }); actions.version.mockResolvedValue({ ok: true }); actions.saveDraft.mockResolvedValue({ ok: true }); actions.discardDraft.mockResolvedValue({ ok: true }); });

  it('publishes from the form name and question text using the existing defaults', async () => {
    const user = userEvent.setup();
    renderWithIntl(<FormBuilder />);
    expect(screen.getByLabelText('Question key')).not.toBeVisible();
    await user.type(screen.getByLabelText('Form name'), 'Visit');
    await user.type(screen.getByLabelText('Question text'), 'How was your visit?');
    await user.click(screen.getByRole('button', { name: 'Publish form' }));
    expect(actions.create).toHaveBeenCalledWith({
      name: 'Visit',
      questions: [
        { key: 'experience', label: 'How was your visit?', type: 'textarea', required: true },
      ],
    });
  });

  it('retains advanced settings and validates choice options when publishing a version', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <FormBuilder
        formId="form-1"
        initialName="Visit"
        initialQuestions={[
          { key: 'channel', label: 'Order type', type: 'single_choice', required: false },
        ]}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Publish new version' }));
    expect(screen.getByRole('alert')).toBeVisible();
    expect(actions.version).not.toHaveBeenCalled();

    await user.click(screen.getByText('Question settings'));
    await user.type(screen.getByLabelText('Options (comma separated)'), 'Pickup, Delivery');
    await user.click(screen.getByLabelText('Required'));
    await user.click(screen.getByRole('button', { name: 'Publish new version' }));
    expect(actions.version).toHaveBeenCalledWith('form-1', {
      name: 'Visit',
      questions: [
        {
          key: 'channel',
          label: 'Order type',
          type: 'single_choice',
          required: true,
          options: ['Pickup', 'Delivery'],
        },
      ],
    });
  });

  it('provides Arabic labels when rendered in an RTL layout', () => {
    render(
      <NextIntlClientProvider locale="ar" timeZone="UTC" messages={{ feedback: arabic, dashboard: arabicDashboard }}>
        <div dir="rtl">
          <FormBuilder />
        </div>
      </NextIntlClientProvider>,
    );
    expect(screen.getByLabelText('اسم النموذج').closest('[dir]')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByLabelText('نص السؤال')).toBeRequired();
    expect(screen.getByRole('button', { name: 'نشر النموذج' })).toBeInTheDocument();
  });

  it('uses unique keys after removing and adding questions', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <FormBuilder
        initialName="Visit"
        initialQuestions={[
          { key: 'question_2', label: 'First', type: 'text', required: false },
          { key: 'question_3', label: 'Second', type: 'text', required: false },
        ]}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Remove question 1' }));
    await user.click(screen.getByRole('button', { name: 'Add question' }));
    await user.type(screen.getAllByLabelText('Question text')[1]!, 'New question');
    await user.click(screen.getByRole('button', { name: 'Publish form' }));
    expect(
      actions.create.mock.lastCall?.[0].questions.map(({ key }: { key: string }) => key),
    ).toEqual(['question_3', 'question_2']);
  });

  it('HFR-12B: a failed or rejected publish keeps the typed draft and says so; a saved new form resets the whole editor', async () => {
    const user = userEvent.setup();
    renderWithIntl(<FormBuilder />);
    const name = screen.getAllByRole('textbox')[0] as HTMLInputElement;
    await user.type(name, 'Draft form');
    await user.type(screen.getAllByRole('textbox')[1] as HTMLInputElement, 'How was it?');

    actions.create.mockResolvedValueOnce({ ok: false, reason: 'failed' });
    await user.click(screen.getByRole('button', { name: /publish form/i }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/something went wrong/i);
    expect((screen.getAllByRole('textbox')[0] as HTMLInputElement).value).toBe('Draft form');
    expect((screen.getAllByRole('textbox')[1] as HTMLInputElement).value).toBe('How was it?');

    actions.create.mockResolvedValueOnce({ ok: false, reason: 'invalid' });
    await user.click(screen.getByRole('button', { name: /publish form/i }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/check the form name/i);
    expect((screen.getAllByRole('textbox')[0] as HTMLInputElement).value).toBe('Draft form');

    actions.create.mockResolvedValueOnce({ ok: true });
    await user.click(screen.getByRole('button', { name: /publish form/i }));
    await vi.waitFor(() => expect((screen.getAllByRole('textbox')[0] as HTMLInputElement).value).toBe(''));
    expect((screen.getAllByRole('textbox')[1] as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('GUIDED-UX-01E: server draft of a new form', () => {
  beforeEach(() => { vi.clearAllMocks(); actions.create.mockResolvedValue({ ok: true }); actions.saveDraft.mockResolvedValue({ ok: true }); actions.discardDraft.mockResolvedValue({ ok: true }); });
  it('starts from the saved draft, saves what is typed without publishing, and discards the draft when the form is published', async () => {
    const user = userEvent.setup();
    renderWithIntl(<FormBuilder initialDraft={{ name: 'Half done', questions: [{ key: 'experience', label: '', type: 'textarea', required: true }] }} />);
    expect((screen.getByLabelText('Form name') as HTMLInputElement).value).toBe('Half done');
    await user.type(screen.getByLabelText('Question text'), 'How was it?');
    await user.click(screen.getByTestId('feedback-form-save-draft'));
    expect(actions.saveDraft).toHaveBeenCalledWith({ name: 'Half done', questions: [{ key: 'experience', label: 'How was it?', type: 'textarea', required: true }] });
    expect(actions.create).not.toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent('Draft saved.');
    await user.click(screen.getByRole('button', { name: 'Publish form' }));
    expect(actions.create).toHaveBeenCalledTimes(1);
    expect(actions.discardDraft).toHaveBeenCalledTimes(1);
  });

  it('keeps what was typed and says so when the draft cannot be saved; editing an existing form offers no draft', async () => {
    const user = userEvent.setup();
    actions.saveDraft.mockResolvedValue({ ok: false });
    const view = renderWithIntl(<FormBuilder />);
    await user.type(screen.getByLabelText('Form name'), 'Keep me');
    await user.click(screen.getByTestId('feedback-form-save-draft'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect((screen.getByLabelText('Form name') as HTMLInputElement).value).toBe('Keep me');
    view.unmount();
    renderWithIntl(<FormBuilder formId="form-1" initialName="Visit" initialQuestions={[{ key: 'a', label: 'A', type: 'text', required: false }]} />);
    expect(screen.queryByTestId('feedback-form-save-draft')).toBeNull();
  });
});

