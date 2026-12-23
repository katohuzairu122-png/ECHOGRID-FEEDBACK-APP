import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import platform from '../../../../../messages/en/platform.json';
import businessCommunity from '../../../../../messages/en/businessCommunity.json';

const apiFetch = vi.fn();
const user = vi.fn();
vi.mock('@/lib/api-client', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a), ApiError: class ApiError extends Error { constructor(message: string, public status: number, public code?: string) { super(message); } } }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: () => user() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/rethrow-control-flow', () => ({ rethrowControlFlow: vi.fn() }));
import { decideCampaignAction } from './actions';
import { DecisionForm } from './decision-form';

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const ID = '11111111-1111-4111-8111-111111111111';
const admin = { platformRole: 'admin', impersonatedBy: null };

describe('decideCampaignAction (TCSA-09D)', () => {
  it('forwards only an approve or reject with a listed reason, to the platform review route', async () => {
    apiFetch.mockReset().mockResolvedValue({ status: 'pending_review', approvals: 1 }); user.mockResolvedValue(admin);
    expect(await decideCampaignAction({}, form({ id: ID, decision: 'approve', reasonCode: 'spam_or_duplicate' }))).toEqual({ ok: true });
    expect(apiFetch).toHaveBeenCalledWith(`/platform/tcsa-reviews/${ID}/decision`, expect.objectContaining({ method: 'POST', body: JSON.stringify({ decision: 'approve', reasonCode: 'spam_or_duplicate' }) }));
  });
  it('refuses malformed input, a suspend decision, and a non-administrator before any API call', async () => {
    apiFetch.mockReset(); user.mockResolvedValue(admin);
    expect(await decideCampaignAction({}, form({ id: 'x', decision: 'approve', reasonCode: 'spam_or_duplicate' }))).toEqual({ error: 'failed' });
    expect(await decideCampaignAction({}, form({ id: ID, decision: 'suspend', reasonCode: 'spam_or_duplicate' }))).toEqual({ error: 'failed' });
    expect(await decideCampaignAction({}, form({ id: ID, decision: 'approve', reasonCode: 'made_up' }))).toEqual({ error: 'failed' });
    user.mockResolvedValue({ platformRole: 'support', impersonatedBy: null });
    expect(await decideCampaignAction({}, form({ id: ID, decision: 'reject', reasonCode: 'spam_or_duplicate' }))).toEqual({ error: 'forbidden' });
    expect(apiFetch).not.toHaveBeenCalled();
  });
  it('reports a conflict (already reviewed, wrong state) distinctly', async () => {
    const { ApiError } = await import('@/lib/api-client');
    user.mockResolvedValue(admin); apiFetch.mockReset().mockRejectedValue(new ApiError('x', 409, 'ALREADY_REVIEWED'));
    expect(await decideCampaignAction({}, form({ id: ID, decision: 'approve', reasonCode: 'spam_or_duplicate' }))).toEqual({ error: 'conflict' });
  });
});

describe('DecisionForm', () => {
  it('shows approve and reject and confirms a recorded decision', async () => {
    apiFetch.mockReset().mockResolvedValue({}); user.mockResolvedValue(admin);
    render(<NextIntlClientProvider locale="en" messages={{ platform, businessCommunity }}><DecisionForm id={ID} /></NextIntlClientProvider>);
    await userEvent.click(screen.getByRole('button', { name: platform.communityModeration.campaigns.approve }));
    await waitFor(() => expect(screen.getByText(platform.communityModeration.campaigns.done)).toBeTruthy());
    expect(screen.getByRole('button', { name: platform.communityModeration.campaigns.reject })).toBeTruthy();
  });
});
