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

import { PostComposer } from './posts-manager';

afterEach(cleanup);
const open = () => render(<PostComposer editing={null} onDone={vi.fn()} defaultLocale="en" />);

describe('GUIDED-UX-01F: the post composer is three steps', () => {
  it('blocks Next until there is post text, keeps typed values across steps, and offers submit only on the last step', () => {
    open();
    const body = screen.getByLabelText('Post text') as HTMLTextAreaElement;
    expect(screen.queryByTestId('post-save-submit')).toBeNull();
    fireEvent.click(screen.getByTestId('post-next'));
    expect(screen.getByRole('alert').textContent).toBe(dashboard.communityPosts.previewEmpty); // still on step 1
    fireEvent.change(body, { target: { value: 'Fresh bread at 7' } });
    fireEvent.click(screen.getByTestId('post-next'));
    expect(screen.getByTestId('post-preview').hasAttribute('hidden')).toBe(false);
    expect(screen.getByTestId('post-preview-rich').textContent).toContain('Fresh bread at 7');
    expect(screen.queryByTestId('post-save-submit')).toBeNull();
    fireEvent.click(screen.getByTestId('post-next'));
    expect(screen.getByTestId('post-save-submit')).toBeTruthy();
    expect(screen.queryByTestId('post-next')).toBeNull();
    fireEvent.click(screen.getByTestId('post-back'));
    fireEvent.click(screen.getByTestId('post-back'));
    expect((screen.getByLabelText('Post text') as HTMLTextAreaElement).value).toBe('Fresh bread at 7');
  });

  it('keeps Save draft on every step', () => {
    open();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Post text'), { target: { value: 'x' } });
    fireEvent.click(screen.getByTestId('post-next'));
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeTruthy();
  });
});
