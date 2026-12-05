import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import { renderWithIntl } from '@/test-utils';
import en from '../../../../../../messages/en/loyalty.json';
import es from '../../../../../../messages/es/loyalty.json';
import fr from '../../../../../../messages/fr/loyalty.json';
import ar from '../../../../../../messages/ar/loyalty.json';
import { PeopleView } from './people-view';
import { NotificationsView } from './notifications/notifications-view';
import { JourneysView } from './journeys/journeys-view';
import { PostActions } from './social-forms';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/actions/community-social', async () => {
  const noop = vi.fn(async () => ({}));
  return { saveProfileAction: noop, followAction: noop, blockAction: noop, createPostAction: noop, likeAction: noop, reshareAction: noop, commentAction: noop, reportAction: noop,
    markReadAction: noop, markAllReadAction: noop, setNotificationPreferenceAction: noop, shareJourneyAction: noop,
    POST_KINDS: ['status', 'purchase_experience', 'recommendation', 'loyalty_journey'],
    REPORT_REASONS: ['hate_or_harassment', 'threats', 'sexual_content', 'illegal_goods_services', 'fraud_or_scam', 'impersonation', 'personal_data', 'misleading_claim', 'competitor_disparagement', 'unsafe_link', 'spam_or_duplicate'] };
});
const ID = '11111111-1111-4111-8111-111111111111';
const NONE: { status: 'ready'; data: { items: never[]; nextCursor: null } } = { status: 'ready', data: { items: [], nextCursor: null } };

describe('People', () => {
  it('asks for a profile first and explains what is shown', () => {
    renderWithIntl(<PeopleView profile={{ displayName: null, bio: null, discoverable: false }} query="" results={null} suggestions={NONE} />);
    expect(screen.getByRole('heading', { level: 1, name: 'People' })).toBeInTheDocument();
    expect(screen.getByText(/Create your profile above/)).toBeInTheDocument();
    expect(screen.getByText(/phone, email and purchases are never shown/)).toBeInTheDocument();
  });
  it('lists people with labelled follow and block controls and never offers messaging', () => {
    renderWithIntl(<PeopleView profile={{ displayName: 'Me', bio: null, discoverable: true }} query="" results={null}
      suggestions={{ status: 'ready', data: { items: [{ customerId: ID, displayName: 'Ann', bio: 'Hi', viewerFollows: false, isSelf: false }], nextCursor: null } }} />);
    expect(screen.getByRole('button', { name: 'Follow Ann' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Block Ann' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /message|chat|inbox|dm/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /message|chat|inbox|dm/i })).toBeNull();
  });
  it('shows a failure as text, not as an empty list', () => {
    renderWithIntl(<PeopleView profile={{ displayName: 'Me', bio: null, discoverable: true }} query="" results={null} suggestions={{ status: 'unavailable' }} />);
    expect(screen.getByRole('status')).toHaveTextContent('People could not be loaded');
  });
});

describe('Notifications and journeys', () => {
  it('marks unread items accessibly and offers a preference per kind, with decisions about your content locked on', () => {
    renderWithIntl(<NotificationsView
      list={{ status: 'ready', data: { items: [
        { id: ID, kind: 'post_like', actorName: 'Ann', subjectKind: 'post', subjectHandle: null, outcome: null, read: false, createdAt: '2026-12-01T10:00:00.000Z' },
        { id: ID.replace('1', '2'), kind: 'moderation_outcome', actorName: null, subjectKind: 'media', subjectHandle: null, outcome: 'rejected', read: true, createdAt: '2026-12-01T09:00:00.000Z' },
      ] } }}
      prefs={{ status: 'ready', data: [{ kind: 'post_like', enabled: true, locked: false }, { kind: 'moderation_outcome', enabled: true, locked: true }] }} />);
    const list = screen.getByRole('list', { name: 'Your notifications' });
    expect(within(list).getByText('Ann liked your post.')).toBeInTheDocument();
    expect(within(list).getByText('Your picture was not approved.')).toBeInTheDocument();
    expect(screen.getByText('Unread')).toBeInTheDocument();
    expect(screen.getByText('Always on')).toBeInTheDocument();
  });
  it('journeys share only by choice', () => {
    renderWithIntl(<JourneysView result={{ status: 'ready', data: [{ awardId: ID, name: 'First visit', description: null, shared: false }] }} />);
    expect(screen.getByRole('button', { name: 'Show First visit on my profile' })).toHaveAttribute('aria-pressed', 'false');
  });
  it('post actions expose like, share, comment, report and block with labels', () => {
    renderWithIntl(<PostActions handle="abcdefghijklmnopqrstuv" liked={false} likeCount={2} commentCount={1} shareCount={0} authorId={ID} authorName="Ann" />);
    expect(screen.getByRole('button', { name: /Like/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('1 comment')).toBeInTheDocument();
    expect(screen.getByLabelText('Add a comment')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Block Ann' })).toBeInTheDocument();
  });
});

describe('Four-language messages', () => {
  const t = (messages: unknown, locale: string) => createTranslator({ locale, messages: { loyalty: messages } as never, namespace: 'loyalty.customer.community.social.notifications' as never });
  it.each([['en', en], ['es', es], ['fr', fr], ['ar', ar]] as const)('%s renders every moderation outcome for post, comment and media', (locale, messages) => {
    const tr = t(messages, locale) as unknown as (k: string, v?: Record<string, string>) => string;
    for (const subject of ['post', 'comment', 'media']) for (const outcome of ['approved', 'rejected', 'removed']) {
      const text = tr('kinds.moderation_outcome', { subject, outcome });
      expect(text.length).toBeGreaterThan(5); expect(text).not.toContain('{');
    }
    expect(tr('kinds.new_follower', { name: 'Ann' })).toContain('Ann');
  });
});
