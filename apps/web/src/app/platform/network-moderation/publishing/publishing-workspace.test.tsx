import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render as renderRaw, screen } from '@testing-library/react';
import { renderWithIntl as render } from '@/test-utils';
import { NextIntlClientProvider } from 'next-intl';
import arCommon from '../../../../../messages/ar/common.json';
import arLoyalty from '../../../../../messages/ar/loyalty.json';
import arPlatform from '../../../../../messages/ar/platform.json';
import userEvent from '@testing-library/user-event';

const action = vi.hoisted(() => ({ publish: vi.fn(), manage: vi.fn() }));
vi.mock('./actions', () => ({ publishingAction: action.publish, manageAction: action.manage }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { PublishingWorkspace, type PublicationItem } from './publishing-workspace';

const item = (over: Partial<PublicationItem> = {}): PublicationItem => ({
  handle: 'A'.repeat(22), title: 'Hello', excerpt: 'Body', contentLocale: 'en', state: 'unpublished', displayStatus: 'draft', pinned: false, revisionNo: 1,
  latestRevisionStatus: 'draft', approvals: 0, reasonCode: null, publishedAt: null, expiresAt: null, createdAt: '2026-12-12T00:00:00Z', ...over,
});

describe('official publishing workspace (MEDIA-01F)', () => {
  beforeEach(() => { action.publish.mockReset(); action.manage.mockReset(); });

  it('renders Arabic publisher controls without expanding content-language permissions', () => {
    renderRaw(<NextIntlClientProvider locale="ar" timeZone="UTC" messages={{ common: arCommon, loyalty: arLoyalty, platform: arPlatform }}><PublishingWorkspace items={[]} tab="all" initial={undefined} unavailable={false} defaultLocale="ar" capabilities={{ canPublish: false, directEnabled: true }} /></NextIntlClientProvider>);
    expect(screen.getByRole('heading', { name: arLoyalty.richEditor.createPost })).toBeVisible();
    expect(screen.getByRole('button', { name: arPlatform.legalAdmin.saveDraft })).toBeVisible();
    const select = screen.getByLabelText(arCommon.language.label) as HTMLSelectElement;
    expect(Array.from(select.options, option => option.value)).toEqual(['en', 'fr', 'es', 'ar']);
    expect(select).toHaveValue('ar');
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  });

  it('shows the identity, counters, live preview and detected hashtags and mentions while typing', async () => {
    render(<PublishingWorkspace items={[]} tab="all" initial={undefined} unavailable={false} defaultLocale="en" capabilities={{ canPublish: true, directEnabled: true }} />);
    expect(screen.getByText('Tentaship Media (Official)')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Post title'), 'WELCOME');
    expect(screen.getByText('7 / 120')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Content'), 'Hi **there** #Tentaship @cafe-one');
    expect(screen.getByText(/33 \/ 4,000/)).toBeTruthy();
    expect(screen.getByText('#tentaship')).toBeTruthy();
    expect(screen.getByText('@cafe-one')).toBeTruthy();
    expect(document.querySelector('[data-rich-content] strong')?.textContent).toBe('there');
  });

  it('uses the selected account language on a single new form; switching content language leaves the draft intact', async () => {
    render(<PublishingWorkspace items={[]} tab="all" initial={undefined} unavailable={false} defaultLocale="ar" capabilities={{ canPublish: true, directEnabled: true }} />);
    const select = screen.getByLabelText('Language');
    const content = screen.getByLabelText('Content');
    expect(screen.getAllByRole('heading', { name: 'Create post' })).toHaveLength(1);
    expect(select).toHaveValue('ar');
    expect(content).toHaveAttribute('dir', 'rtl');
    await userEvent.type(content, 'Draft copy');
    await userEvent.selectOptions(select, 'fr');
    expect(select).toHaveValue('fr');
    expect(content).toHaveValue('Draft copy');
    expect(content).toHaveAttribute('lang', 'fr');
    expect(content).toHaveAttribute('dir', 'ltr');
  });

  it('preserves the language of an existing revision instead of re-tagging it with the account language', () => {
    render(<PublishingWorkspace items={[]} tab="all" initial={{ handle: 'x', title: 'Title', body: 'Draft', locale: 'es', basedOn: 'draft' }} unavailable={false} defaultLocale="ar" capabilities={{ canPublish: true, directEnabled: true }} />);
    expect(screen.getByLabelText('Language')).toHaveValue('es');
    expect(screen.getByLabelText('Content')).toHaveAttribute('lang', 'es');
  });

  it('disables Publish when the text is empty or over 4,000 characters, and says so', async () => {
    render(<PublishingWorkspace items={[]} tab="all" initial={undefined} unavailable={false} defaultLocale="en" capabilities={{ canPublish: true, directEnabled: true }} />);
    const publish = screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    const area = screen.getByLabelText('Content');
    await userEvent.click(area);
    await userEvent.paste('x'.repeat(4001));
    expect(publish.disabled).toBe(true);
    expect(screen.getByText(/too long/)).toBeTruthy();
  });

  it('labels every list row with its true status and offers only the actions that fit', () => {
    render(<PublishingWorkspace tab="all" initial={undefined} unavailable={false} defaultLocale="en" capabilities={{ canPublish: true, directEnabled: true }} items={[
      item({ handle: 'B'.repeat(22), displayStatus: 'pending_review', latestRevisionStatus: 'submitted', approvals: 1 }),
      item({ handle: 'C'.repeat(22), state: 'published', displayStatus: 'published', publishedAt: '2026-12-01T00:00:00Z', expiresAt: '2027-01-01T00:00:00Z' }),
      item({ handle: 'D'.repeat(22), state: 'suspended', displayStatus: 'restricted' }),
      item({ handle: 'E'.repeat(22), state: 'archived', displayStatus: 'archived' }),
    ]} />);
    expect(screen.getByText('Pending review — not public')).toBeTruthy();
    expect(screen.getAllByText('Published').length).toBeGreaterThanOrEqual(2); // the tab link and the status badge
    expect(screen.getByText('Restricted by moderation — not public')).toBeTruthy();
    expect(screen.getByText('Archived — not public')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Pin' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Restore' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Archive' })).toHaveLength(1);
    // a moderator-restricted post cannot be withdrawn or restored from this screen
    expect(screen.getAllByRole('button', { name: 'Withdraw' })).toHaveLength(3);
  });

  it('keeps the unavailable features visibly disabled instead of pretending to offer them', () => {
    render(<PublishingWorkspace items={[]} tab="all" initial={undefined} unavailable={false} defaultLocale="en" capabilities={{ canPublish: true, directEnabled: true }} />);
    expect(screen.getByText(/Scheduling and audience targeting are not enabled for publication/)).toBeTruthy();
  });

  it('MEDIA-01-RBAC-01: without publishing authority (or while the control is closed) the screen offers Submit for review, never Publish, and says why', () => {
    const { unmount } = render(<PublishingWorkspace items={[]} tab="all" initial={undefined} unavailable={false} defaultLocale="en" capabilities={{ canPublish: false, directEnabled: true }} />);
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Submit for review' })).toBeTruthy();
    expect(screen.getByRole('note').textContent).toMatch(/no official publishing authority/);
    unmount();
    render(<PublishingWorkspace items={[]} tab="all" initial={undefined} unavailable={false} defaultLocale="en" capabilities={{ canPublish: true, directEnabled: false }} />);
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(screen.getByRole('note').textContent).toMatch(/not switched on/);
  });
});
