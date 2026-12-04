import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../messages/en/loyalty.json';
import ar from '../../../messages/ar/loyalty.json';
import { DEFAULT_DESIGN } from '@/lib/card-designs';

vi.mock('@/lib/actions/card-designs', () => ({ cardDesignAction: vi.fn() }));
vi.mock('@/lib/actions/card-assets', () => ({ uploadCardAssetAction: vi.fn() }));
import { CardDesigner } from './card-designer';

const show = (props: Partial<React.ComponentProps<typeof CardDesigner>> = {}, locale: 'en' | 'ar' = 'en') =>
  render(
    <div dir={locale === 'ar' ? 'rtl' : 'ltr'} lang={locale}>
      <NextIntlClientProvider locale={locale} timeZone="UTC" messages={{ loyalty: locale === 'ar' ? ar : en }}>
        <CardDesigner programmeId="p1" initial={{ ...DEFAULT_DESIGN, programmeName: 'Cafe' }} {...props} />
      </NextIntlClientProvider>
    </div>,
  );

describe('CardDesigner (CONT-01)', () => {
  it('updates the live preview as the owner edits, without calling the API', () => {
    show();
    const card = screen.getByTestId('card-preview');
    expect(card).toHaveTextContent('Cafe');
    fireEvent.change(screen.getByLabelText('Programme name'), { target: { value: 'Brew Club' } });
    expect(card).toHaveTextContent('Brew Club');
    fireEvent.change(screen.getByLabelText('Background'), { target: { value: '#000000' } });
    expect(card.style.backgroundColor).toBe('rgb(0, 0, 0)');
    fireEvent.click(screen.getByRole('checkbox', { name: 'QR code' }));
    expect(screen.queryByRole('group', { name: 'Card preview' })?.querySelector('div[aria-label="QR code"]')).toBeNull();
  });
  it('starts from one of five editable templates: it fills the form and the preview, and stays editable', () => {
    const styles = ['classic', 'bold', 'soft', 'fresh', 'minimal'];
    const starters = styles.map((style, i) => ({ id: `LP-01.${style}`, style, design: { programmeName: `Stamp ${i}`, backgroundColor: '#111827', textColor: '#ffffff', accentColor: '#f97316', stampIcon: 'star' as const, progressStyle: 'stamps_grid' as const } }));
    show({ starters });
    expect(screen.getAllByRole('button', { name: /^Use the .* template$/ })).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Use the Bold template' }));
    expect(screen.getByTestId('card-preview').style.backgroundColor).toBe('rgb(17, 24, 39)');
    expect(screen.getByTestId('card-preview')).toHaveTextContent('Stamp 1');
    fireEvent.change(screen.getByLabelText('Programme name'), { target: { value: 'My club' } });
    expect(screen.getByTestId('card-preview')).toHaveTextContent('My club');
  });

  it('shows no template section when none are offered', () => {
    show();
    expect(screen.queryByText('Start from a template')).toBeNull();
  });

  it('offers check and save, and no publish control until a draft exists', () => {
    show();
    expect(screen.getByRole('button', { name: 'Check design' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  });
  it('shows publish with an explicit confirmation field once a draft exists, and archive only when something is published', () => {
    show({ designId: 'd1' });
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /confirm this change/i })).not.toBeChecked();
    expect(screen.queryByRole('button', { name: 'Archive published design' })).toBeNull();
  });
  it('has no upload or link field: visual settings only, no URL or file input', () => {
    const { container } = show({ designId: 'd1', publishedId: 'd0' });
    expect(container.querySelector('input[type="file"], input[type="url"]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Archive published design' })).toBeInTheDocument();
  });
  it('renders in Arabic with right-to-left direction', () => {
    const { container } = show({}, 'ar');
    expect(container.firstElementChild).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('button', { name: ar.cardDesigner.actions.save })).toBeInTheDocument();
  });

  it('OD-37: shows image pickers only for the business\'s own ready images of the right kind, and an honest note when upload is unavailable', () => {
    const ids = { logo: '6f0f1c5e-0000-4000-8000-0000000000a1', bg: '6f0f1c5e-0000-4000-8000-0000000000a2' };
    const assets = [{ id: ids.logo, kind: 'card_logo', width: 200, height: 100, status: 'ready' }, { id: ids.bg, kind: 'card_background', width: 800, height: 400, status: 'ready' }];
    const { unmount } = show({ assets });
    const logo = screen.getByLabelText('Logo') as HTMLSelectElement;
    expect([...logo.options].map((o) => o.value)).toEqual(['', ids.logo]); // the background image is not offered for the logo slot
    fireEvent.change(logo, { target: { value: ids.logo } });
    expect(screen.getByTestId('card-preview').querySelector('img')?.getAttribute('src')).toBe(`/dashboard/loyalty/card/asset/${ids.logo}`);
    expect(screen.getByTestId('asset-upload')).toBeInTheDocument();
    unmount();
    show({ assets: null });
    expect(screen.getByTestId('assets-unavailable')).toBeInTheDocument();
    expect(screen.queryByTestId('asset-pickers')).toBeNull();
  });

  it('OD-37 stamps: offers earned/unearned stamp pickers from card_stamp images only, and previews the pair on the card', () => {
    const e = '6f0f1c5e-0000-4000-8000-0000000000b1'; const u = '6f0f1c5e-0000-4000-8000-0000000000b2'; const logo = '6f0f1c5e-0000-4000-8000-0000000000a1';
    show({ assets: [{ id: e, kind: 'card_stamp', width: 64, height: 64, status: 'ready' }, { id: u, kind: 'card_stamp', width: 64, height: 64, status: 'ready' }, { id: logo, kind: 'card_logo', width: 200, height: 100, status: 'ready' }] });
    const earned = screen.getByLabelText('Stamp (earned)') as HTMLSelectElement;
    const unearned = screen.getByLabelText('Stamp (not yet earned)') as HTMLSelectElement;
    expect([...earned.options].map((o) => o.value)).toEqual(['', e, u]); // a logo is never offered as a stamp
    expect(screen.getByTestId('stamp-hint')).toBeInTheDocument();
    fireEvent.change(earned, { target: { value: e } });
    expect(screen.getByTestId('card-preview').querySelector('[data-custom-stamp]')).toBeNull(); // pair or nothing
    fireEvent.change(unearned, { target: { value: u } });
    const srcs = [...screen.getByTestId('card-preview').querySelectorAll('[data-custom-stamp] img')].map((i) => i.getAttribute('src'));
    expect(srcs).toContain(`/dashboard/loyalty/card/asset/${e}`);
    expect(srcs).toContain(`/dashboard/loyalty/card/asset/${u}`);
  });
});
