import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en/dashboard.json';
import feedbackEn from '../../../../messages/en/feedback.json';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/actions/guided', () => ({ setReminderAction: vi.fn(async () => ({})) }));
const m = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('@/lib/unfinished-tasks', async () => ({
  ...(await vi.importActual<object>('@/lib/unfinished-tasks')),
  loadUnfinishedTasks: m.load,
}));
vi.mock('next-intl/server', async () => {
  const { createTranslator, createFormatter } = await import('next-intl');
  const messages = { dashboard: en, feedback: feedbackEn };
  return {
    getTranslations: async (ns: string) => createTranslator({ locale: 'en', messages, namespace: ns as 'dashboard' }),
    getFormatter: async () => createFormatter({ locale: 'en' }),
  };
});

import { UnfinishedTasksPanel } from './unfinished-tasks-panel';
import { setReminderAction } from '@/lib/actions/guided';

const show = async () => {
  render(<NextIntlClientProvider locale="en" messages={{ dashboard: en }}>{await UnfinishedTasksPanel({ businessId: 'b1' })}</NextIntlClientProvider>);
};
beforeEach(() => vi.clearAllMocks());

describe('UnfinishedTasksPanel (GUIDED-UX-01D)', () => {
  it('GUIDED-UX-01E: a feedback form draft is listed with the form workspace name and links to the form builder', async () => {
    m.load.mockResolvedValue({ status: 'ready', tasks: [{ workflow: 'feedback_form', count: 1, lastEditedAt: null }] });
    await show();
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('/dashboard/feedback/forms');
    expect(link).toHaveTextContent('Feedback forms · Drafts: 1');
  });
  it('lists each workflow with its draft count and a link to the feature page, and shows no draft text', async () => {
    m.load.mockResolvedValue({ status: 'ready', tasks: [
      { workflow: 'survey', count: 2, lastEditedAt: '2026-12-20T10:00:00.000Z' },
      { workflow: 'loyalty_programme', count: 1, lastEditedAt: null },
    ] });
    await show();
    const links = screen.getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/dashboard/surveys/my', '/dashboard/loyalty/programme']);
    expect(links[0]).toHaveTextContent('Survey · Drafts: 2');
    expect(links[0]).toHaveTextContent('Last edited');
    expect(links[1]).not.toHaveTextContent('Last edited');
  });
  it('shows a calm empty state, an unavailable state (never zero) and hides entirely when the caller may see no source', async () => {
    m.load.mockResolvedValue({ status: 'ready', tasks: [] });
    await show();
    expect(screen.getByText(en.overview.unfinished.empty)).toBeInTheDocument();
  });
  it('unavailable is not rendered as an empty list', async () => {
    m.load.mockResolvedValue({ status: 'unavailable' });
    await show();
    expect(screen.getByText(en.overview.unfinished.unavailable)).toBeInTheDocument();
    expect(screen.queryByText(en.overview.unfinished.empty)).toBeNull();
  });
  it('renders nothing when forbidden', async () => {
    m.load.mockResolvedValue({ status: 'forbidden' });
    expect(await UnfinishedTasksPanel({ businessId: 'b1' })).toBeNull();
  });

  it('each row offers snooze and dismiss, which send only the workflow key; a failed update shows a message', async () => {
    m.load.mockResolvedValue({ status: 'ready', tasks: [{ workflow: 'survey', count: 1, lastEditedAt: null }] });
    await show();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: en.overview.unfinished.snooze }));
    expect(setReminderAction).toHaveBeenCalledWith('survey', 'snooze');
    vi.mocked(setReminderAction).mockResolvedValueOnce({ error: true });
    await user.click(screen.getByRole('button', { name: en.overview.unfinished.dismiss }));
    expect(setReminderAction).toHaveBeenLastCalledWith('survey', 'dismiss');
    expect(await screen.findByRole('alert')).toHaveTextContent(en.overview.unfinished.actionError);
  });
});
