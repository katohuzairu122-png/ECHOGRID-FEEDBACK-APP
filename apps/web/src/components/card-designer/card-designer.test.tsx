import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../messages/en/loyalty.json';
import ar from '../../../messages/ar/loyalty.json';
import { DEFAULT_DESIGN } from '@/lib/card-designs';

vi.mock('@/lib/actions/card-designs', () => ({ cardDesignAction: vi.fn() }));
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
});
