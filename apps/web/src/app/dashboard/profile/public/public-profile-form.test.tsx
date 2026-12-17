import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '../../../../../messages/en/dashboard.json';
import { PublicProfileForm } from './public-profile-form';
import { businessPublicProfileAction } from '@/lib/actions/business-public-profile';

vi.mock('@/lib/actions/business-public-profile', () => ({ businessPublicProfileAction: vi.fn() }));

const wrap = (ui: React.ReactElement) => render(<NextIntlClientProvider locale="en" messages={{ dashboard: messages }}>{ui}</NextIntlClientProvider>);
const empty = { websiteUrl: null, translations: [], locations: [] };
const body0 = (container: HTMLElement) => JSON.parse((container.querySelector('input[name="content"]') as HTMLInputElement).value);
const payload = (container: HTMLElement) => JSON.parse((container.querySelector('input[name="content"]') as HTMLInputElement).value);

describe('PublicProfileForm', () => {
  it('shows only the primary language and builds the draft from the filled fields only', async () => {
    const { container } = wrap(<PublicProfileForm content={empty} version={2} canSubmit publicationState="unpublished" />);
    expect(container.querySelectorAll('fieldset[lang]')).toHaveLength(1); // only the primary language is editable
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

  it('puts the account-opening language first and marks required and optional fields (BP-06)', () => {
    const { container } = wrap(<PublicProfileForm content={empty} version={1} canSubmit publicationState="unpublished" defaultLocale="fr" />);
    const langs = [...container.querySelectorAll('fieldset[lang]')].map((f) => f.getAttribute('lang'));
    expect(langs).toEqual(['fr']);
    expect(screen.getByTestId('required-legend')).toBeInTheDocument();
    expect(screen.getAllByTestId('tag-required').length).toBeGreaterThanOrEqual(6); // 3 default-language fields + language + places
    expect(screen.getAllByTestId('tag-optional').length).toBeGreaterThanOrEqual(4); // website, hours, contact, links
    expect(screen.getByText(/Your default language, chosen when you opened your account/)).toBeInTheDocument();
  });

  it('preserves an existing hidden translation when editing the primary language', async () => {
    const fr = { locale: 'fr', displayName: 'Cafe Bleu', summary: 'Cafe', description: 'Description' };
    const { container } = wrap(<PublicProfileForm content={{ ...empty, translations: [fr] }} version={1} canSubmit publicationState="unpublished" />);
    await userEvent.type(document.getElementById('pp-name-en')!, 'Blue Cafe');
    expect(payload(container).translations).toContainEqual(fr);
    expect(document.getElementById('pp-name-fr')).toBeNull();
  });

  it('falls back to English when the default language is unknown', () => {
    const { container } = wrap(<PublicProfileForm content={empty} version={1} canSubmit publicationState="unpublished" defaultLocale="zz" />);
    expect(container.querySelector('fieldset[lang]')!.getAttribute('lang')).toBe('en');
  });

  it('highlights skipped required fields and blocks send-for-review, but still lets a draft be saved', async () => {
    wrap(<PublicProfileForm content={empty} version={1} canSubmit publicationState="unpublished" defaultLocale="en" />);
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull(); // nothing flagged before the first attempt
    await userEvent.click(screen.getByRole('button', { name: 'Send for review' }));
    expect(screen.getByText('Some required details are missing. They are highlighted below.')).toBeInTheDocument();
    for (const id of ['pp-name-en', 'pp-summary-en', 'pp-desc-en']) expect(document.getElementById(id)).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById('pp-name-fr')).toBeNull(); // optional translations are not displayed
    await userEvent.type(document.getElementById('pp-name-en')!, 'Cafe');
    expect(document.getElementById('pp-name-en')).not.toHaveAttribute('aria-invalid');
  });

  it('BDPN-FIX-03C: marks, explains and focuses the exact field the API refused, and keeps what was typed', async () => {
    vi.mocked(businessPublicProfileAction).mockResolvedValue({
      errorCode: 'INVALID',
      fieldErrors: [{ field: 'translations[0].summary', rule: 'contact_pattern' }, { field: 'locations[0].country_code', rule: 'invalid_country' }, { field: 'website_url', rule: 'invalid_host' }],
    });
    wrap(<PublicProfileForm content={empty} version={0} canSubmit publicationState="unpublished" />);
    await userEvent.type(document.getElementById('pp-name-en')!, 'Cafe Aroma');
    await userEvent.type(document.getElementById('pp-summary-en')!, 'Call 0123 456 7890');
    await userEvent.type(document.getElementById('pp-loc-label-0')!, 'Main shop');
    await userEvent.type(document.getElementById('pp-loc-city-0')!, 'London');
    await userEvent.type(document.getElementById('pp-loc-country-0')!, 'ZZ');
    await userEvent.type(document.getElementById('pp-website')!, 'https://bad');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const summary = document.getElementById('pp-summary-en')!;
    expect(await screen.findByText(/Remove web addresses, email addresses and phone numbers/)).toBeInTheDocument();
    expect(summary).toHaveAttribute('aria-invalid', 'true');
    expect(summary).toHaveAttribute('aria-describedby', 'pp-summary-en-error');
    const messages3 = screen.getAllByTestId('field-error').map((e) => e.textContent);
    expect(messages3).toHaveLength(3);
    expect(messages3[0]).toMatch(/Remove web addresses/);
    expect(messages3.some((m) => /two-letter country code, for example GB/.test(m ?? ''))).toBe(true);
    expect(messages3.some((m) => /full https:\/\/ address/.test(m ?? ''))).toBe(true);
    // The first refused field is focused. Focus moves in an effect that runs after the error text is
    // committed, so on a slow runner findByText can return before it; wait for the focus itself.
    await waitFor(() => expect(document.activeElement).toBe(summary));
    // Nothing the person typed was lost, and fields that were accepted are not marked.
    expect(summary).toHaveValue('Call 0123 456 7890');
    expect(document.getElementById('pp-name-en')).not.toHaveAttribute('aria-invalid');
    expect(document.getElementById('pp-loc-country-0')).toHaveValue('ZZ');
  });
});
