import { afterEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { cleanup, renderWithIntl, screen, waitFor } from '@/test-utils';

const m = vi.hoisted(() => ({ save: vi.fn(), refresh: vi.fn() }));
vi.mock('@/lib/cashier/language-handoff-action', () => ({ acceptCashierLanguageOffer: m.save }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }));
import { CashierLanguageOffer } from './cashier-language-offer';

function open(fragment: string) {
  window.history.replaceState(null, '', '/cashier/login' + fragment);
  renderWithIntl(<CashierLanguageOffer />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('cashier handoff offer', () => {
  it('uses the native language label and requires a deliberate save before refreshing', async () => {
    m.save.mockResolvedValue(true);
    open('#cashier-language=ar');
    expect(screen.getByText('العربية')).toHaveAttribute('dir', 'rtl');
    expect(m.save).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(m.refresh).toHaveBeenCalledTimes(1));
    expect(m.save).toHaveBeenCalledWith('ar');
    expect(window.location.hash).toBe('');
  });

  it('cancels without sending a preference write or changing the route', async () => {
    open('#cashier-language=fr');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(m.save).not.toHaveBeenCalled();
    expect(m.refresh).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/cashier/login');
    expect(window.location.hash).toBe('');
  });

  it('does not offer an inactive language', () => {
    open('#cashier-language=ur');
    expect(screen.queryByRole('region', { name: 'Language' })).not.toBeInTheDocument();
    expect(m.save).not.toHaveBeenCalled();
  });
});
