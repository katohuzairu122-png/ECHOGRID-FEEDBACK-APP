import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import en from '../../../../../messages/en/businessCommunity.json';
import { publicationView } from '@/lib/community-publication-view';

vi.mock('server-only', () => ({}));
const resolve = (namespace: string, key: string, values?: Record<string, unknown>) => {
  const value = [...namespace.split('.'), ...key.split('.')].reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], { businessCommunity: en });
  if (typeof value !== 'string') throw new Error(`missing message ${namespace}.${key}`);
  return value.replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name] ?? `{${name}}`));
};
vi.mock('next-intl', () => ({ useTranslations: (namespace: string) => (key: string, values?: Record<string, unknown>) => resolve(namespace, key, values) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/actions/business-posts', () => ({ archivePostAction: vi.fn(), savePostAction: vi.fn(), submitPostAction: vi.fn(), uploadPostImageAction: vi.fn(), previewScreeningAction: vi.fn() }));
vi.mock('@/components/legal-center/legal-context-link', () => ({ LegalContextLink: () => null }));

import { PostError, PublicationNotice } from './posts-manager';

describe('direct-publication states', () => {
  afterEach(cleanup);
  it('published: only when the server put the post live', () => {
    render(<PublicationNotice view={publicationView('live', { outcome: 'publish_direct', reasons: [] })} />);
    expect(screen.getByTestId('publication-state').dataset.state).toBe('published');
  });
  it('targeted review lists reason groups, never raw codes or post text', () => {
    render(<PublicationNotice view={publicationView('awaiting_review', { outcome: 'route_to_review', reasons: ['picture_attached', 'not_verified', 'terms_not_acknowledged'] })} />);
    const box = screen.getByTestId('publication-state');
    expect(box.dataset.state).toBe('targeted');
    expect(box.textContent).toContain('Targeted review required');
    expect(box.textContent).toContain('The subject, language or picture needs a closer look.');
    expect(box.textContent).toContain('Your business verification or profile needs attention.');
    expect(box.textContent).toContain('Acknowledging the Community Standards is required before direct publication.');
    expect(box.textContent).not.toMatch(/picture_attached|not_verified/);
  });
  it('the terms-only state, the ordinary review note and a post that was never decided', () => {
    render(<PublicationNotice view={publicationView('awaiting_review', { outcome: 'route_to_review', reasons: ['terms_not_acknowledged'] })} />);
    expect(screen.getByTestId('publication-state').dataset.state).toBe('terms');
    cleanup();
    render(<PublicationNotice view={publicationView('awaiting_review', { outcome: 'route_to_review', reasons: ['control_off'] })} />);
    expect(screen.queryByTestId('publication-state')).toBeNull();
    expect(screen.getByText(en.posts.awaitingNote)).toBeTruthy();
    cleanup();
    const { container } = render(<PublicationNotice view={publicationView('draft', null)} />);
    expect(container.innerHTML).toBe('');
  });
  it('correction required and unavailable have their own messages', () => {
    render(<PostError error="correction" />);
    expect(screen.getByRole('alert').textContent).toBe('Correction required. Fix the highlighted items, then submit again.');
    cleanup();
    render(<PostError error="unavailable" />);
    expect(screen.getByRole('alert').textContent).toBe('Publication is unavailable right now. Your draft is saved.');
    cleanup();
    render(<PostError error="inactive" />);
    expect(screen.getByRole('alert').textContent).toBe(en.posts.errors.inactive);
  });
});
