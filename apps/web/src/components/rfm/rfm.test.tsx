import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../messages/en/loyalty.json';
import ar from '../../../messages/ar/loyalty.json';
import es from '../../../messages/es/loyalty.json';
import fr from '../../../messages/fr/loyalty.json';

vi.mock('@/lib/actions/rfm', () => ({ rfmAction: vi.fn() }));
import { RfmConfigForm } from './rfm-config-form';
import { RfmLifecycle } from './rfm-lifecycle';

const msgs = { en, ar, es, fr } as const;
const show = (ui: React.ReactNode, locale: keyof typeof msgs = 'en') =>
  render(<div dir={locale === 'ar' ? 'rtl' : 'ltr'} lang={locale}><NextIntlClientProvider locale={locale} timeZone="UTC" messages={{ loyalty: { rfmSegments: msgs[locale].rfmSegments } }}>{ui}</NextIntlClientProvider></div>);

describe('RfmConfigForm (CONT-11)', () => {
  it('starts empty: no threshold or rule is pre-filled', () => {
    const { container } = show(<RfmConfigForm />);
    for (const name of ['recencyDayBounds', 'frequencyBounds', 'monetaryBounds', 'lookbackDays']) {
      expect((container.querySelector(`[name="${name}"]`) as HTMLInputElement).value).toBe('');
    }
    expect([...container.querySelectorAll('select')].every((s) => (s as HTMLSelectElement).value === '')).toBe(true);
  });
  it('offers preview and save-draft only; nothing activates from this form', () => {
    show(<RfmConfigForm />);
    expect(screen.getByRole('button', { name: 'Preview counts' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save as draft' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /activate/i })).toBeNull();
  });
  it('keeps numeric fields left-to-right inside an Arabic layout', () => {
    const { container } = show(<RfmConfigForm />, 'ar');
    expect((container.querySelector('[name="monetaryBounds"]') as HTMLInputElement).dir).toBe('ltr');
    expect(screen.getByRole('button', { name: 'حفظ كمسودة' })).toBeInTheDocument();
  });
  it('renders in all four locales', () => {
    for (const l of ['en', 'ar', 'es', 'fr'] as const) {
      const { unmount } = show(<RfmConfigForm />, l);
      expect(screen.getAllByRole('button').length).toBe(2);
      unmount();
    }
  });
});

describe('RfmLifecycle', () => {
  it('requires a confirmation box, offers activate only for drafts, and nothing for archived', () => {
    const { container, rerender } = show(<RfmLifecycle configId="c1" status="draft" />);
    expect(screen.getByRole('checkbox', { name: 'I confirm' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Activate' })).toBeInTheDocument();
    rerender(<div><NextIntlClientProvider locale="en" timeZone="UTC" messages={{ loyalty: { rfmSegments: en.rfmSegments } }}><RfmLifecycle configId="c1" status="active" /></NextIntlClientProvider></div>);
    expect(screen.queryByRole('button', { name: 'Activate' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Archive' })).toBeInTheDocument();
    rerender(<div><NextIntlClientProvider locale="en" timeZone="UTC" messages={{ loyalty: { rfmSegments: en.rfmSegments } }}><RfmLifecycle configId="c1" status="archived" /></NextIntlClientProvider></div>);
    expect(container.querySelector('form')).toBeNull();
  });
});
