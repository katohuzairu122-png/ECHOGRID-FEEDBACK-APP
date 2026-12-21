import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import business from '../../../../../messages/en/businessCommunity.json';
import dashboard from '../../../../../messages/en/dashboard.json';
import loyalty from '../../../../../messages/en/loyalty.json';
import common from '../../../../../messages/en/common.json';

vi.mock('server-only', () => ({}));
const tree = { businessCommunity: business, dashboard, loyalty, common };
const resolve = (namespace: string, key: string, values?: Record<string, unknown>) => {
  const value = [...namespace.split('.'), ...key.split('.')].reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], tree);
  if (typeof value !== 'string') throw new Error(`missing message ${namespace}.${key}`);
  return value.replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name] ?? `{${name}}`));
};
vi.mock('next-intl', () => ({ useTranslations: (namespace: string) => (key: string, values?: Record<string, unknown>) => resolve(namespace, key, values) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/actions/business-posts', () => ({
  archivePostAction: vi.fn(), restorePostAction: vi.fn(), savePostAction: vi.fn(), submitPostAction: vi.fn(), uploadPostImageAction: vi.fn(), previewScreeningAction: vi.fn(), loadPostImageLibraryAction: vi.fn(),
}));
vi.mock('@/components/legal-center/legal-context-link', () => ({ LegalContextLink: () => null }));

import { PostsManager } from './posts-manager';
import { submitPostAction } from '@/lib/actions/business-posts';
import type { BusinessPost } from '@/lib/business-posts';

const base: BusinessPost = {
  handle: 'AbCdEfGhIjKlMnOpQrStUv', stage: 'live', latestRevisionNo: 1, reasonCode: null, title: null, category: null, body: 'Hello', linkUrl: null, contentLocale: 'en', imageAssetId: null,
  publishedAt: '2026-01-01T10:00:00.000Z', createdAt: '2026-01-01T09:00:00.000Z', editableUntil: new Date(Date.now() + 5 * 3600_000 + 120_000).toISOString(), editRemainingSeconds: 5 * 3600 + 120,
  editable: true, canArchive: true, canRestore: false, publication: null,
};
const show = (post: Partial<BusinessPost>) => render(<PostsManager posts={[{ ...base, ...post }]} writable defaultLocale="en" formatDate={{ [base.handle]: 'Jan 1, 2026' }} />);

describe('OPS-COR-01B post lifecycle in the workspace', () => {
  afterEach(cleanup);
  it('a published post shows the Published section, the time left, Edit and Archive', () => {
    show({});
    expect(screen.getByRole('heading', { name: /Published/ })).toBeTruthy();
    expect(screen.getByTestId('edit-window').textContent).toMatch(/Editing closes in 5h [12]m/);
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Archive' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
  });
  it('after 24 hours the edit action is gone and the reason is shown; archiving stays available', () => {
    show({ editable: false, editRemainingSeconds: 0, editableUntil: '2026-01-02T10:00:00.000Z' });
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.getByTestId('edit-window').dataset.open).toBe('false');
    expect(screen.getByRole('button', { name: 'Archive' })).toBeTruthy();
  });
  it('an archived post sits in Archived with Restore, and no Archive action', () => {
    show({ stage: 'archived', canArchive: false, canRestore: true });
    expect(screen.getByRole('heading', { name: /Archived/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Restore' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
  });
  it('a draft shows no countdown (it has never been published)', () => {
    show({ stage: 'draft', publishedAt: null, editableUntil: null, editRemainingSeconds: 0, canArchive: false });
    expect(screen.queryByTestId('edit-window')).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
  });
  it('an accepted submission opens the sent-for-review confirmation', async () => {
    vi.mocked(submitPostAction).mockResolvedValue({ ok: true, handle: base.handle });
    show({ stage: 'draft', publishedAt: null });
    fireEvent.click(screen.getByRole('button', { name: /Submit for review/ }));
    const dialog = await screen.findByTestId('post-sent-dialog');
    expect(dialog.textContent).toMatch(/Awaiting review/);
    expect(dialog.textContent).toMatch(/Waiting for the platform's review/);
  });
});
