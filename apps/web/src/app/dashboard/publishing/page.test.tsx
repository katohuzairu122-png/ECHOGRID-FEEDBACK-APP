import { createTranslator } from 'next-intl';
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import en from '../../../../messages/en/dashboard.json';
import { apiFetch } from '@/lib/api-client';
import { getBusinessPosts } from '@/lib/business-posts';
import PublishingOverviewPage from './page';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: async () => ({ id: 'b1' }) }));
vi.mock('@/lib/api-client', async (orig) => ({ ...(await orig<typeof import('@/lib/api-client')>()), apiFetch: vi.fn() }));
vi.mock('@/lib/business-posts', async (orig) => ({ ...(await orig<typeof import('@/lib/business-posts')>()), getBusinessPosts: vi.fn() }));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) => createTranslator({ locale: 'en', messages: { dashboard: en }, namespace: namespace as never }),
}));

const profile = (over: object = {}) => ({
  publicationState: 'unpublished', version: 1, profileHandle: null, suspended: false, lastRejection: null,
  open: { revisionId: 'r', revisionNo: 1, status: 'draft', input: { presentation: { publishProgramme: true }, translations: [], locations: [] } },
  readiness: { stage: 'incomplete', pendingReview: false, missing: [{ field: 'category', rule: 'required' }] },
  ...over,
});

describe('/dashboard/publishing (BP-03)', () => {
  beforeEach(() => { vi.mocked(apiFetch).mockReset(); vi.mocked(getBusinessPosts).mockReset(); });

  it('shows the profile stage, the loyalty listing choice and post counts as three separate cards', async () => {
    vi.mocked(apiFetch).mockResolvedValue(profile());
    vi.mocked(getBusinessPosts).mockResolvedValue({ state: 'ready', posts: [{ stage: 'live' }, { stage: 'live' }, { stage: 'rejected' }] as never });
    renderWithIntl(await PublishingOverviewPage());
    expect(within(screen.getByTestId('publishing-profile')).getByText('Incomplete')).toBeInTheDocument();
    expect(within(screen.getByTestId('publishing-profile')).getByText('Choose a business category.')).toBeInTheDocument();
    expect(within(screen.getByTestId('publishing-loyalty')).getByText(/Shown on your listing/)).toBeInTheDocument();
    expect(within(screen.getByTestId('publishing-loyalty')).getByText(/Being listed never enrols anyone/)).toBeInTheDocument();
    expect(within(screen.getByTestId('posts-count-live')).getByText('2')).toBeInTheDocument();
    expect(within(screen.getByTestId('posts-count-rejected')).getByText('1')).toBeInTheDocument();
  });

  it('degrades each card independently when a read is denied or unavailable', async () => {
    const { ApiError } = await import('@/lib/api-client');
    vi.mocked(apiFetch).mockRejectedValue(new ApiError('forbidden', 403));
    vi.mocked(getBusinessPosts).mockResolvedValue({ state: 'unavailable' });
    renderWithIntl(await PublishingOverviewPage());
    expect(within(screen.getByTestId('publishing-profile')).getByText('Your role cannot view the public profile.')).toBeInTheDocument();
    expect(within(screen.getByTestId('publishing-posts')).getByRole('alert')).toHaveTextContent('unavailable');
  });
});
