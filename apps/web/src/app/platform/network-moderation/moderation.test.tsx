import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api-error';
import { moderatePost } from './actions';
import { moderationPath } from './moderation';
import NetworkModerationPage from './page';
import { ModerationWorkspace } from './workspace';

import { moderationClientIntl } from './test-locale';

const mocks = vi.hoisted(() => ({
  locale: 'en',
  api: vi.fn(),
  refresh: vi.fn(),
  user: vi.fn(),
  revalidate: vi.fn(),
  redirect: vi.fn(() => {
    throw Object.assign(new Error('REDIRECT'), { digest: 'NEXT_REDIRECT' });
  }),
  notFound: vi.fn(() => {
    throw Error('NOT_FOUND');
  }),
}));
vi.mock('next-intl', async (importOriginal) => ({
  ...await importOriginal<typeof import('next-intl')>(),
  useTranslations: (namespace: Parameters<ReturnType<typeof moderationClientIntl>['useTranslations']>[0]) => moderationClientIntl(() => mocks.locale).useTranslations(namespace),
}));
vi.mock('next-intl/server', async () => (await import('./test-locale')).moderationIntl(() => mocks.locale));
vi.mock('@/lib/api-client', async () => ({
  ...(await import('@/lib/api-error')),
  apiFetch: mocks.api,
}));
vi.mock('@/lib/platform', () => ({ getCurrentUser: mocks.user }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));
vi.mock('next/navigation', () => ({
  notFound: mocks.notFound,
  redirect: mocks.redirect,
  useRouter: () => ({ refresh: mocks.refresh }),
}));

const labels = { title: 'Community moderation', pending: 'Pending approval', savedDrafts: 'Saved drafts' };
const admin = { platformRole: 'admin', impersonatedBy: null };
const handle = 'a'.repeat(22);
const revisionId = '12345678-1234-1234-1234-123456789abc';
const draftFields = { operation: 'create', body: 'Official news', locale: 'en' };
const pendingRevision = {
  revisionId,
  postHandle: handle,
  revisionNo: 3,
  body: 'Official news',
  contentLocale: 'en',
  linkUrl: 'https://example.test',
  submittedAt: null,
  approvals: 1,
};
function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.locale = 'en';
  mocks.user.mockResolvedValue(admin);
  mocks.api.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe('moderation server boundary', () => {
  it.each([
    null,
    { platformRole: null },
    { platformRole: 'support' },
    { platformRole: 'billing' },
    { ...admin, impersonatedBy: 'operator' },
  ])('denies the page and mutation for %j before calling moderation API', async (user) => {
    mocks.user.mockResolvedValue(user);
    await expect(NetworkModerationPage()).rejects.toThrow('NOT_FOUND');
    await expect(moderatePost({}, form(draftFields))).resolves.toHaveProperty('error');
    expect(mocks.api).not.toHaveBeenCalled();
  });

  it('loads the enabled queue for an administrator and never caches it', async () => {
    mocks.api.mockResolvedValue([]);
    expect(await NetworkModerationPage()).toBeTruthy();
    expect(mocks.api).toHaveBeenCalledExactlyOnceWith(moderationPath + '/queue', {
      cache: 'no-store',
    });
  });

  it('preserves the flag-off 404 for a platform admin', async () => {
    mocks.api.mockRejectedValue(new ApiError('Not found.', 404, 'NOT_FOUND'));
    await expect(NetworkModerationPage()).rejects.toThrow('NOT_FOUND');
    await expect(moderatePost({}, form(draftFields))).resolves.toHaveProperty('error');
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it.each([new ApiError('private database detail', 503), new Error('private transport detail')])(
    'offers safe temporary queue recovery without an empty-queue claim or mutation controls',
    async (error) => {
      mocks.api.mockRejectedValue(error);
      render(await NetworkModerationPage());
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Pending approval queue could not be loaded',
      );
      expect(screen.queryByText(/private/)).not.toBeInTheDocument();
      expect(screen.queryByText('No revisions are awaiting review.')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Approve revision' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Create draft' })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Moderation history' })).toHaveAttribute(
        'href',
        moderationPath + '/history',
      );
      expect(screen.getByRole('link', { name: 'Saved drafts' })).toHaveAttribute(
        'href',
        moderationPath + '/drafts',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(mocks.refresh).toHaveBeenCalledOnce();
      expect(mocks.api).toHaveBeenCalledExactlyOnceWith(moderationPath + '/queue', {
        cache: 'no-store',
      });
      expect(mocks.revalidate).not.toHaveBeenCalled();
    },
  );

  it.each([401, 403])('preserves queue API access denial (%s)', async (status) => {
    mocks.api.mockRejectedValue(new ApiError('private', status));
    await expect(NetworkModerationPage()).rejects.toThrow('NOT_FOUND');
  });

  it.each([400, 429])(
    'leaves non-temporary queue errors on the existing error boundary (%s)',
    async (status) => {
      const error = new ApiError('private', status);
      mocks.api.mockRejectedValue(error);
      await expect(NetworkModerationPage()).rejects.toBe(error);
    },
  );

  it('preserves redirect control flow and distinguishes a genuine empty queue', async () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), {
      digest: 'NEXT_REDIRECT;replace;/login;307;',
    });
    mocks.api.mockRejectedValueOnce(redirect);
    await expect(NetworkModerationPage()).rejects.toBe(redirect);
    mocks.api.mockResolvedValueOnce([]);
    render(await NetworkModerationPage());
    expect(screen.getByText('No revisions are awaiting review.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create draft' })).toBeEnabled();
  });

  it('creates, edits, and submits through the existing draft APIs', async () => {
    mocks.api
      .mockResolvedValueOnce({ handle })
      .mockResolvedValueOnce({ revisionNo: 2 })
      .mockResolvedValueOnce({ status: 'submitted' });
    await expect(moderatePost({}, form(draftFields))).resolves.toHaveProperty('handle', handle);
    await expect(
      moderatePost({}, form({ ...draftFields, operation: 'save', target: handle })),
    ).resolves.toHaveProperty('handle', handle);
    await expect(
      moderatePost({}, form({ operation: 'submit', target: handle })),
    ).resolves.toHaveProperty('notice');
    expect(mocks.api.mock.calls).toEqual([
      [
        moderationPath + '/posts',
        {
          method: 'POST',
          body: JSON.stringify({ body: 'Official news', contentLocale: 'en', linkUrl: null }),
        },
      ],
      [
        moderationPath + '/posts/' + handle + '/draft',
        {
          method: 'PUT',
          body: JSON.stringify({ body: 'Official news', contentLocale: 'en', linkUrl: null }),
        },
      ],
      [moderationPath + '/posts/' + handle + '/submit', { method: 'POST' }],
    ]);
  });

  it.each([
    { ...draftFields, body: 'a'.repeat(4001) },
    { ...draftFields, link: 'http://example.test' },
    { operation: 'approve', target: '../posts' },
    { operation: 'reject', target: revisionId, reason: 'private note' },
    { operation: 'withdraw', target: handle },
  ])('rejects invalid or unconfirmed requests', async (fields) => {
    await expect(moderatePost({}, form(fields as Record<string, string>))).resolves.toHaveProperty(
      'error',
    );
    expect(mocks.api).not.toHaveBeenCalled();
  });

  it.each(['pin', 'unpin'])(
    'requires confirmation before %s reaches the API',
    async (operation) => {
      const result = await moderatePost({}, form({ operation, target: handle }));
      expect(result.error).toContain('Confirm the action');
      expect(mocks.api).not.toHaveBeenCalled();
      expect(mocks.revalidate).not.toHaveBeenCalled();
    },
  );

  it.each(['pin', 'unpin'])(
    'uses the existing confirmed %s endpoint and returns its authoritative state',
    async (operation) => {
      const post = {
        handle,
        state: 'published',
        pinned: operation === 'pin',
        expiresAt: '2026-12-18T10:00:00Z',
      };
      mocks.api.mockResolvedValue(post);
      expect(await moderatePost({}, form({ operation, target: handle, confirm: 'on' }))).toEqual({
        notice: 'Post updated.',
        post,
      });
      expect(mocks.api).toHaveBeenCalledExactlyOnceWith(
        `${moderationPath}/posts/${handle}/${operation}`,
        { method: 'POST' },
      );
      expect(mocks.revalidate).toHaveBeenCalledExactlyOnceWith(moderationPath);
    },
  );

  it('returns a successfully submitted saved draft to the queue without swallowing the redirect', async () => {
    mocks.api.mockResolvedValue({ status: 'submitted' });
    await expect(
      moderatePost({}, form({ operation: 'submit', target: handle, returnToQueue: 'on' })),
    ).rejects.toThrow('REDIRECT');
    expect(mocks.redirect).toHaveBeenCalledExactlyOnceWith(moderationPath);
  });

  it('reports the first approval without implying publication', async () => {
    mocks.api.mockResolvedValue({ status: 'recorded', approvals: 1, required: 2 });
    const result = await moderatePost({}, form({ operation: 'approve', target: revisionId }));
    expect(result).toEqual({ notice: 'Approval recorded (1 of 2).' });
  });

  it.each([403, 409])(
    'reports API denial or stale state (%s) without false success',
    async (status) => {
      mocks.api.mockRejectedValue(new ApiError('Internal detail', status));
      const result = await moderatePost({}, form({ operation: 'approve', target: revisionId }));
      expect(result.error).toBeTruthy();
      expect(result.error).not.toContain('Internal detail');
      expect(result.notice).toBeUndefined();
      expect(mocks.revalidate).not.toHaveBeenCalled();
    },
  );

  it('routes approved rejection and suspension reasons to their own targets', async () => {
    mocks.api.mockResolvedValueOnce({ status: 'rejected' }).mockResolvedValueOnce({
      handle,
      state: 'suspended',
      pinned: false,
      expiresAt: '2025-01-01T00:00:00Z',
    });
    const reason = 'unsafe_link';
    await expect(
      moderatePost({}, form({ operation: 'reject', target: revisionId, reason })),
    ).resolves.toHaveProperty('notice', 'Revision rejected.');
    await expect(
      moderatePost({}, form({ operation: 'suspend', target: handle, reason, confirm: 'on' })),
    ).resolves.toHaveProperty('post.state', 'suspended');
    expect(mocks.api.mock.calls).toEqual([
      [
        moderationPath + '/revisions/' + revisionId + '/reject',
        { method: 'POST', body: '{"reasonCode":"unsafe_link"}' },
      ],
      [
        moderationPath + '/posts/' + handle + '/suspend',
        { method: 'POST', body: '{"reasonCode":"unsafe_link"}' },
      ],
    ]);
  });
});

describe('moderation workspace', () => {
  it('localizes rejection reason labels without changing submitted reason codes', () => {
    mocks.locale = 'ar';
    render(<ModerationWorkspace labels={labels} queue={[pendingRevision]} />);
    const reason = moderationClientIntl(() => 'ar').useTranslations('businessCommunity.posts.reasons');
    expect(screen.getAllByRole('option', { name: reason('unsafe_link') })[0]).toHaveValue('unsafe_link');
    expect(screen.getByLabelText(moderationClientIntl(() => 'ar').useTranslations('platform.communityModeration')('postHandle'))).toHaveAttribute('name', 'target');
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it('presents the queue, visible progress, labels, and keyboard access without activating proposed links', async () => {
    render(<ModerationWorkspace labels={labels} queue={[pendingRevision]} />);
    expect(screen.getByRole('heading', { name: 'Pending approval' })).toBeVisible();
    expect(screen.getByText('1 of 2 approvals')).toBeVisible();
    expect(screen.getByText('https://example.test')).toBeVisible();
    expect(screen.queryByRole('link', { name: /example/ })).toBeNull();
    expect(screen.getByLabelText('Post text')).toBeVisible();
    const user = userEvent.setup();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Approve revision' })).toHaveFocus();
    await user.tab();
    expect(screen.getAllByLabelText('Moderation reason')[0]).toHaveFocus();
  });

  it('submits the selected pending revision by keyboard and announces the result', async () => {
    mocks.api.mockResolvedValue({ status: 'recorded', approvals: 1, required: 2 });
    render(<ModerationWorkspace labels={labels} queue={[pendingRevision]} />);
    const user = userEvent.setup();
    await user.tab();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('status')).toHaveTextContent('Approval recorded (1 of 2).');
    expect(mocks.api).toHaveBeenCalledExactlyOnceWith(
      moderationPath + '/revisions/' + revisionId + '/approve',
      { method: 'POST' },
    );
  });

  it('presents an empty queue and keeps authoring independently available', () => {
    render(<ModerationWorkspace labels={labels} queue={[]} />);
    expect(screen.getByText('No revisions are awaiting review.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create draft' })).toBeEnabled();
  });
  it('resets confirmation when pin action or post handle changes', async () => {
    render(<ModerationWorkspace labels={labels} queue={[]} />);
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Action', { exact: true }), 'pin');
    await user.type(screen.getByLabelText('Post handle', { exact: true }), handle);
    await user.click(screen.getByLabelText('Apply this action to the specified post'));
    expect(screen.getByLabelText('Apply this action to the specified post')).toBeChecked();
    await user.selectOptions(screen.getByLabelText('Action', { exact: true }), 'unpin');
    expect(screen.getByLabelText('Apply this action to the specified post')).not.toBeChecked();
    await user.click(screen.getByLabelText('Apply this action to the specified post'));
    await user.clear(screen.getByLabelText('Post handle', { exact: true }));
    await user.type(screen.getByLabelText('Post handle', { exact: true }), 'b'.repeat(22));
    expect(screen.getByLabelText('Apply this action to the specified post')).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Apply action' }));
    expect(mocks.api).not.toHaveBeenCalled();
  });
});

describe('moderator image preview (CP2-04)', () => {
  const IMG = '3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e6f';

  it('shows the picture of a submitted revision beside its text, with approve and reject still available', () => {
    render(<ModerationWorkspace labels={labels} queue={[{ ...pendingRevision, imageAssetId: IMG, requiredApprovals: 1 }]} />);
    const img = screen.getByRole('img', { name: /picture attached to this post/i });
    expect(img).toHaveAttribute('src', `/platform/network-moderation/image/${revisionId}`);
    expect(screen.getByText('1 of 1 approvals')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve revision' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reject/i })).toBeInTheDocument();
  });

  it('shows no picture area for a text-only revision (unchanged)', () => {
    render(<ModerationWorkspace labels={labels} queue={[pendingRevision]} />);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByTestId('review-image')).not.toBeInTheDocument();
    expect(screen.getByText('1 of 2 approvals')).toBeInTheDocument();
  });

  it('tells the moderator plainly when the picture cannot be loaded, instead of hiding the gap', () => {
    render(<ModerationWorkspace labels={labels} queue={[{ ...pendingRevision, imageAssetId: IMG }]} />);
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByRole('alert')).toHaveTextContent(/could not be loaded/i);
    expect(screen.getByText('Official news')).toBeInTheDocument();
  });
});
