import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '../../../../../messages/en/dashboard.json';
import { PublicProfileForm } from './public-profile-form';

vi.mock('@/lib/actions/business-public-profile', () => ({ businessPublicProfileAction: vi.fn() }));

const wrap = (ui: React.ReactElement) => render(<NextIntlClientProvider locale="en" messages={{ dashboard: messages }}>{ui}</NextIntlClientProvider>);
const empty = { websiteUrl: null, translations: [], locations: [] };
const payload = (container: HTMLElement) => JSON.parse((container.querySelector('input[name="content"]') as HTMLInputElement).value);

describe('PublicProfileForm', () => {
  it('offers every supported language and builds the draft from the filled fields only', async () => {
    const { container } = wrap(<PublicProfileForm content={empty} version={2} canSubmit publicationState="unpublished" />);
    expect(screen.getAllByRole('group')).toHaveLength(4 + 0); // one fieldset per language
    await userEvent.type(document.getElementById('pp-name-en')!, '  Cafe Aroma ');
    await userEvent.type(document.getElementById('pp-loc-label-0')!, 'Main shop');
    await userEvent.type(document.getElementById('pp-loc-city-0')!, 'London');
    await userEvent.type(document.getElementById('pp-loc-country-0')!, 'gb');
    const body = payload(container);
    expect(body.translations).toEqual([{ locale: 'en', displayName: 'Cafe Aroma', summary: null, description: null }]);
    expect(body.locations).toEqual([expect.objectContaining({ kind: 'place', label: 'Main shop', city: 'London', countryCode: 'GB' })]);
    expect((container.querySelector('input[name="version"]') as HTMLInputElement).value).toBe('2');
  });

  it('shows the send-for-review opt-in only to people who may submit, and the update wording once live', () => {
    const { rerender } = wrap(<PublicProfileForm content={empty} version={0} canSubmit={false} publicationState="unpublished" />);
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /for review/ })).not.toBeInTheDocument();
    rerender(<NextIntlClientProvider locale="en" messages={{ dashboard: messages }}><PublicProfileForm content={empty} version={1} canSubmit publicationState="published" /></NextIntlClientProvider>);
    expect(screen.getByRole('button', { name: 'Send update for review' })).toBeInTheDocument();
  });

  it('adds and removes locations, and never leaves zero rows to remove', async () => {
    wrap(<PublicProfileForm content={empty} version={0} canSubmit publicationState="unpublished" />);
    expect(screen.queryByRole('button', { name: 'Remove this location' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add a location' }));
    expect(screen.getAllByRole('button', { name: 'Remove this location' })).toHaveLength(2);
    await userEvent.click(screen.getAllByRole('button', { name: 'Remove this location' })[0]!);
    expect(screen.queryByRole('button', { name: 'Remove this location' })).not.toBeInTheDocument();
  });
});
