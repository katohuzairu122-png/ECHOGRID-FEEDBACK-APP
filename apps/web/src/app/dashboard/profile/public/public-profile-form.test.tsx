import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '../../../../../messages/en/dashboard.json';
import { PublicProfileForm } from './public-profile-form';

vi.mock('@/lib/actions/business-public-profile', () => ({ businessPublicProfileAction: vi.fn() }));

const wrap = (ui: React.ReactElement) => render(<NextIntlClientProvider locale="en" messages={{ dashboard: messages }}>{ui}</NextIntlClientProvider>);
const empty = { websiteUrl: null, translations: [], locations: [] };
const body0 = (container: HTMLElement) => JSON.parse((container.querySelector('input[name="content"]') as HTMLInputElement).value);
const payload = (container: HTMLElement) => JSON.parse((container.querySelector('input[name="content"]') as HTMLInputElement).value);

describe('PublicProfileForm', () => {
  it('offers every supported language and builds the draft from the filled fields only', async () => {
    const { container } = wrap(<PublicProfileForm content={empty} version={2} canSubmit publicationState="unpublished" />);
    expect(container.querySelectorAll('fieldset[lang]')).toHaveLength(4); // one fieldset per language
    expect(body0(container).presentation).toBeNull(); // nothing optional filled: nothing published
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

  it('builds hours, contact, social links and the show-my-programme choice only from what was filled in', async () => {
    const { container } = wrap(<PublicProfileForm content={empty} version={0} canSubmit publicationState="unpublished" />);
    fireEvent.change(screen.getByLabelText('Mon opens'), { target: { value: '09:00' } });
    fireEvent.change(screen.getByLabelText('Mon closes'), { target: { value: '17:30' } });
    await userEvent.click(screen.getAllByLabelText('Closed')[6]!); // Sunday
    await userEvent.type(screen.getByLabelText('Contact phone (international format)'), '+441134960000');
    await userEvent.type(screen.getByLabelText('Instagram'), 'https://instagram.com/blue');
    await userEvent.click(screen.getByLabelText('Show my active loyalty programme on my public page'));
    expect(payload(container).presentation).toEqual({
      hours: [{ day: 'mon', intervals: [{ open: '09:00', close: '17:30' }] }, { day: 'sun', closed: true }],
      social: [{ platform: 'instagram', url: 'https://instagram.com/blue' }],
      contact: { email: null, phone: '+441134960000' },
      publishProgramme: true,
    });
  });
});
