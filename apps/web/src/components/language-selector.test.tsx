import { SUPPORTED_LOCALES, LOCALE_REGISTRY } from '@echo-grid-feedback/shared-types';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl as render } from '@/test-utils';
import { LanguageSelector } from './language-selector';
import { setLanguageAction } from '@/lib/actions/language';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/lib/actions/language', () => ({ setLanguageAction: vi.fn() }));

describe('LanguageSelector', () => {
  beforeEach(() => vi.clearAllMocks());

  it('offers every supported language by its own name, current locale selected', () => {
    render(<LanguageSelector />);
    const select = screen.getByLabelText('Language');
    expect(select).toHaveValue('en');
    expect(screen.getAllByRole('option').map(option => option.getAttribute('value'))).toEqual(SUPPORTED_LOCALES);
    for (const locale of SUPPORTED_LOCALES) {
      expect(screen.getByRole('option', { name: LOCALE_REGISTRY[locale].nativeName })).toBeInTheDocument();
    }
  });

  it('offers a keyboard-accessible search by native or English name and keeps registered drafts hidden', async () => {
    const user = userEvent.setup();
    render(<LanguageSelector />);
    await user.tab();
    expect(screen.getByRole('button', { name: 'Search languages' })).toHaveFocus();
    await user.keyboard('{Enter}{Tab}');
    const search = screen.getByRole('searchbox', { name: 'Search languages' });
    expect(search).toHaveFocus();
    await user.type(search, 'espanol');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['English', 'Español']);
    await user.clear(search);
    await user.type(search, 'Urdu');
    if (SUPPORTED_LOCALES.includes('ur')) {
      expect(screen.getByRole('option', { name: 'اردو' })).toBeInTheDocument();
    } else {
      expect(screen.getByRole('status')).toHaveTextContent('No available languages match');
      expect(screen.queryByRole('option', { name: 'اردو' })).not.toBeInTheDocument();
    }
  });

  it('saves the choice then refreshes the page', async () => {
    vi.mocked(setLanguageAction).mockResolvedValue({ ok: true });
    render(<LanguageSelector />);
    await userEvent.setup().selectOptions(screen.getByLabelText('Language'), 'fr');
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(setLanguageAction).toHaveBeenCalledWith('fr');
  });

  it('passes the explicit browser-only option without changing the default account save signature', async () => {
    vi.mocked(setLanguageAction).mockResolvedValue({ ok: true });
    render(<LanguageSelector browserOnly />);
    await userEvent.setup().selectOptions(screen.getByLabelText('Language'), 'fr');
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(setLanguageAction).toHaveBeenCalledWith('fr', true);
  });

  it('does not refresh when the save is rejected', async () => {
    vi.mocked(setLanguageAction).mockResolvedValue({ ok: false });
    render(<LanguageSelector />);
    await userEvent.setup().selectOptions(screen.getByLabelText('Language'), 'es');
    await waitFor(() => expect(setLanguageAction).toHaveBeenCalled());
    expect(refresh).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save the language');
    expect(screen.getByLabelText('Language')).toHaveValue('en');
  });
});
