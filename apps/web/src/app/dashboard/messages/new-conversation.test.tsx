import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NewConversation } from './new-conversation';
import { apiFetch } from '@/lib/api-client';

vi.mock('server-only', () => ({}));
vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock('@/lib/api-client', () => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/actions/messaging', () => ({ startConversationAction: vi.fn() }));

describe('NewConversation (MSG-D01)', () => {
  beforeEach(() => {
    vi.mocked(apiFetch).mockReset();
  });

  it('lists contactable loyal customers with a start button, and open for an existing thread', async () => {
    vi.mocked(apiFetch).mockResolvedValue([
      { customerId: 'c1', fullName: 'Amina', phone: null, hasConversation: false },
      { customerId: 'c2', fullName: null, phone: '+256700000000', hasConversation: true },
    ]);
    render(await NewConversation({ businessId: 'b1', query: 'am' }));
    expect(apiFetch).toHaveBeenCalledWith('/messaging/contactable-customers?limit=20&q=am', { businessId: 'b1' });
    expect(screen.getByText('Amina')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'startCta' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'openCta' })).toBeInTheDocument();
  });

  it('shows an empty state when nobody can be contacted', async () => {
    vi.mocked(apiFetch).mockResolvedValue([]);
    render(await NewConversation({ businessId: 'b1', query: '' }));
    expect(screen.getByText('noContactable')).toBeInTheDocument();
  });

  it('shows an error state when the list cannot load, and the start error reason', async () => {
    vi.mocked(apiFetch).mockImplementation(() => {
      throw new Error('down');
    });
    const el = await NewConversation({ businessId: 'b1', query: '', startError: 'notContactable' });
    render(el);
    expect(screen.getByText('newUnavailable')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('startError.notContactable');
  });
});
