import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import en from '../../../../../messages/en/businessCommunity.json';
import loyaltyEn from '../../../../../messages/en/loyalty.json';
import type { BusinessNotice } from '@/lib/business-notices-view';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ appeal: vi.fn(), refresh: vi.fn() }));
const resolve = (namespace: string, key: string, values?: Record<string, unknown>) => {
  const value = [...namespace.split('.'), ...key.split('.')].reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], { businessCommunity: en, loyalty: loyaltyEn });
  if (typeof value !== 'string') throw new Error(`missing message ${namespace}.${key}`);
  return value.replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name] ?? `{${name}}`));
};
vi.mock('next-intl', () => ({ useTranslations: (namespace: string) => (key: string, values?: Record<string, unknown>) => resolve(namespace, key, values) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock('@/lib/actions/business-notices', () => ({ appealNoticeAction: m.appeal }));

import { NoticeList } from './notice-list';

const notice = (over: Partial<BusinessNotice> = {}): BusinessNotice => ({
  id: '3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e6f', kind: 'post_removal', reasonCode: 'spam_or_duplicate', effectCode: 'post_removed', automatedChecksContributed: false,
  postHandle: 'AbCdEfGhIjKlMnOpQrStUv', createdAt: '2026-01-01T10:00:00.000Z', appealDeadlineAt: '2026-01-31T10:00:00.000Z', appealed: false, appealOutcome: null, ...over,
});
const dates = { '3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e6f': { created: '1 Jan 2026', deadline: '31 Jan 2026' } };
const NOW = Date.parse('2026-01-10T00:00:00Z');

describe('NoticeList', () => {
  afterEach(() => { cleanup(); m.appeal.mockReset(); m.refresh.mockReset(); });

  it('shows the action, rule, statement of reasons, date and appeal deadline', () => {
    render(<NoticeList notices={[notice({ automatedChecksContributed: true })]} now={NOW} dates={dates} />);
    const card = screen.getByTestId('community-notice');
    expect(card.textContent).toContain('Post removed');
    expect(card.textContent).toContain('1 Jan 2026');
    expect(card.textContent).toContain('The post was taken down.');
    expect(card.textContent).toContain('spam or duplicate');
    expect(card.textContent).toContain('Automated checks contributed. A person made the decision.');
    expect(card.textContent).toContain('You can appeal this decision until 31 Jan 2026.');
    expect(card.dataset.appeal).toBe('available');
  });

  it('MEDIA-FINAL-01B: gives corrective-action guidance and tracks the appeal from decision to final decision, never offering reinstatement', () => {
    render(<NoticeList notices={[notice({ kind: 'rejection', effectCode: 'revision_rejected' })]} now={NOW} dates={dates} />);
    expect(screen.getByTestId('notice-guidance').textContent).toContain('Edit the post so that it follows the rule shown');
    expect(screen.getByRole('link', { name: 'View the post' }).getAttribute('href')).toBe('/dashboard/community/posts#post-AbCdEfGhIjKlMnOpQrStUv');
    expect(screen.getByTestId('appeal-track').dataset.step).toBe('decision');
    cleanup();
    render(<NoticeList notices={[notice({ kind: 'level_change', effectCode: 'level_2', postHandle: null, appealed: true })]} now={NOW} dates={dates} />);
    expect(screen.getByTestId('notice-guidance').textContent).toContain('never automatically');
    expect(screen.queryByRole('link', { name: 'View the post' })).toBeNull();
    expect(screen.getByTestId('appeal-track').dataset.step).toBe('appeal');
    cleanup();
    render(<NoticeList notices={[notice({ appealed: true, appealOutcome: 'upheld' })]} now={NOW} dates={dates} />);
    expect(screen.getByTestId('appeal-track').dataset.step).toBe('final');
    expect(screen.getByText('Appeal decided: the original decision stands.')).toBeTruthy();
  });

  it('offers no appeal form after the deadline, after an appeal, or when the server gave no deadline', () => {
    render(<NoticeList notices={[notice({ appealDeadlineAt: '2026-01-05T00:00:00Z' })]} now={NOW} dates={dates} />);
    expect(screen.queryByText('Appeal this decision')).toBeNull();
    expect(screen.getByText('The appeal period has ended.')).toBeTruthy();
    cleanup();
    render(<NoticeList notices={[notice({ appealed: true })]} now={NOW} dates={dates} />);
    expect(screen.queryByText('Appeal this decision')).toBeNull();
    expect(screen.getByText('Appeal received. It is waiting for review.')).toBeTruthy();
    cleanup();
    render(<NoticeList notices={[notice({ appealed: true, appealOutcome: 'overturned' })]} now={NOW} dates={dates} />);
    expect(screen.getByText('Appeal decided: the decision was reversed.')).toBeTruthy();
    cleanup();
    render(<NoticeList notices={[notice({ appealDeadlineAt: null })]} now={NOW} dates={dates} />);
    expect(screen.getByText('This decision cannot be appealed.')).toBeTruthy();
  });

  it('opens an accessible appeal form, sends the statement and shows a server refusal', async () => {
    m.appeal.mockResolvedValue({ error: 'already' });
    render(<NoticeList notices={[notice()]} now={NOW} dates={dates} />);
    fireEvent.click(screen.getByText('Appeal this decision'));
    const field = screen.getByLabelText('Why do you disagree?') as HTMLTextAreaElement;
    expect(field.maxLength).toBe(1000);
    fireEvent.change(field, { target: { value: 'This was a mistake.' } });
    fireEvent.click(screen.getByText('Send appeal'));
    await waitFor(() => expect(screen.getByTestId('appeal-error').textContent).toBe('An appeal was already filed for this decision.'));
    expect(m.appeal).toHaveBeenCalledTimes(1);
    expect((m.appeal.mock.calls[0]![1] as FormData).get('statement')).toBe('This was a mistake.');
  });

  it('maps a post removed after a report to the same plain-language action', () => {
    render(<NoticeList notices={[notice({ effectCode: 'post_removed_after_report' })]} now={NOW} dates={dates} />);
    expect(screen.getByTestId('community-notice').textContent).toContain('The post was taken down.');
  });
});
