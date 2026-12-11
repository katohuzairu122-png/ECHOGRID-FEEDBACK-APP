import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { SCREENING_CHECK_IDS, type ScreeningResult } from '@echo-grid-feedback/shared-types';
import en from '../../../../../messages/en/businessCommunity.json';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ preview: vi.fn() }));
const resolve = (namespace: string, key: string, values?: Record<string, unknown>) => {
  const value = [...namespace.split('.'), ...key.split('.')].reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], { businessCommunity: en });
  if (typeof value !== 'string') throw new Error(`missing message ${namespace}.${key}`);
  return value.replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name] ?? `{${name}}`));
};
vi.mock('next-intl', () => ({ useTranslations: (namespace: string) => (key: string, values?: Record<string, unknown>) => resolve(namespace, key, values) }));
vi.mock('@/lib/actions/business-posts', () => ({ previewScreeningAction: m.preview }));

import { CommunityRulesChecklist } from './community-rules-checklist';

const full = (over: Partial<ScreeningResult> = {}): ScreeningResult => ({
  policyVersion: 'builtin-provisional-1', verdict: 'eligible', progress: { passed: 9, total: 9 },
  checks: SCREENING_CHECK_IDS.map((id) => ({ id, status: 'passed' as const, applicable: id !== 'terms_acknowledgement' })), ...over,
});
const props = { body: 'Hello', linkUrl: '', contentLocale: 'en', imageAssetId: null, maxChars: 2000 };
const settle = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(700); }); };

describe('CommunityRulesChecklist', () => {
  beforeEach(() => { vi.useFakeTimers(); m.preview.mockReset(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('renders nothing while the control is closed', async () => {
    m.preview.mockResolvedValue({ state: 'closed' });
    const { container } = render(<CommunityRulesChecklist {...props} />);
    await settle();
    expect(container.innerHTML).toBe('');
  });

  it('shows every applicable check, the progress and a ready-for-review (never published) verdict', async () => {
    m.preview.mockResolvedValue({ state: 'ready', result: full() });
    render(<CommunityRulesChecklist {...props} />);
    await settle();
    expect(screen.getAllByTestId('rules-check')).toHaveLength(9);
    expect(screen.getByText('9 of 9 checks passed')).toBeTruthy();
    expect(screen.getByTestId('rules-checker-verdict').textContent).toBe('No problems found. Ready to submit for review.');
    expect(screen.getByTestId('rules-checker-verdict').textContent).not.toMatch(/publish|approved|live/i);
    expect(screen.getByTestId('rules-checker').textContent).not.toMatch(/approved automatically|will be published/i);
    expect(screen.getByText(/An administrator still reviews every post/)).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100');
  });

  it('gives an actionable instruction for a failed check and a fix count', async () => {
    const checks = full().checks.map((c) => (c.id === 'contact_info' ? { ...c, status: 'needs_correction' as const, reasonCode: 'email_or_phone' as const } : c));
    m.preview.mockResolvedValue({ state: 'ready', result: full({ checks, verdict: 'correction_required', progress: { passed: 8, total: 9 } }) });
    render(<CommunityRulesChecklist {...props} body="call 0771234567" />);
    await settle();
    const row = screen.getAllByTestId('rules-check').find((r) => r.getAttribute('data-check') === 'contact_info')!;
    expect(within(row).getByText('Needs correction')).toBeTruthy();
    expect(within(row).getByText('Remove email addresses and phone numbers.')).toBeTruthy();
    expect(screen.getByTestId('rules-checker-verdict').textContent).toBe('Items to fix: 1');
  });

  it('shows review required with its reason', async () => {
    const checks = full().checks.map((c) => (c.id === 'prohibited_content' ? { ...c, status: 'review_required' as const, reasonCode: 'image_not_screened' as const } : c));
    m.preview.mockResolvedValue({ state: 'ready', result: full({ checks, verdict: 'review_required' }) });
    render(<CommunityRulesChecklist {...props} imageAssetId="00000000-0000-4000-8000-000000000000" />);
    await settle();
    expect(screen.getByText('Review required')).toBeTruthy();
    expect(screen.getByText(/Pictures are not screened automatically/)).toBeTruthy();
  });

  it('says it is unavailable on failure and never shows a pass', async () => {
    m.preview.mockResolvedValue({ state: 'unavailable' });
    render(<CommunityRulesChecklist {...props} />);
    await settle();
    expect(screen.getByRole('status').textContent).toMatch(/not available right now/);
    expect(screen.queryAllByTestId('rules-check')).toHaveLength(0);
    expect(screen.queryByText('Passed')).toBeNull();
  });

  it('treats a thrown action as unavailable', async () => {
    m.preview.mockRejectedValue(new Error('network'));
    render(<CommunityRulesChecklist {...props} />);
    await settle();
    expect(screen.getByTestId('rules-checker').getAttribute('data-state')).toBe('unavailable');
  });

  it('debounces typing into one call and sends only the content (no verdict)', async () => {
    m.preview.mockResolvedValue({ state: 'ready', result: full() });
    const { rerender } = render(<CommunityRulesChecklist {...props} body="a" />);
    for (const body of ['ab', 'abc', 'abcd']) { rerender(<CommunityRulesChecklist {...props} body={body} />); await act(async () => { await vi.advanceTimersByTimeAsync(100); }); }
    await settle();
    expect(m.preview).toHaveBeenCalledTimes(1);
    expect(m.preview).toHaveBeenCalledWith({ body: 'abcd', linkUrl: '', contentLocale: 'en', imageAssetId: null });
  });

  it('ignores a stale answer that arrives after a newer one', async () => {
    let releaseFirst: (v: unknown) => void = () => undefined;
    m.preview
      .mockImplementationOnce(() => new Promise((r) => { releaseFirst = r; }))
      .mockResolvedValueOnce({ state: 'ready', result: full({ verdict: 'review_required' }) });
    const { rerender } = render(<CommunityRulesChecklist {...props} body="first" />);
    await settle();
    rerender(<CommunityRulesChecklist {...props} body="second" />);
    await settle();
    expect(screen.getByTestId('rules-checker').getAttribute('data-verdict')).toBe('review_required');
    await act(async () => { releaseFirst({ state: 'ready', result: full({ verdict: 'eligible' }) }); });
    expect(screen.getByTestId('rules-checker').getAttribute('data-verdict')).toBe('review_required');
  });
});
