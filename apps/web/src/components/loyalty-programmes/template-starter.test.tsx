import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../messages/en/loyalty.json';
import es from '../../../messages/es/loyalty.json';
import fr from '../../../messages/fr/loyalty.json';
import ar from '../../../messages/ar/loyalty.json';
import { buildTemplateInput, isTemplateId, type ProgrammeTemplateDto } from '@/lib/programme-templates';

vi.mock('@/lib/actions/programme-templates', () => ({ createFromTemplateAction: vi.fn() }));
import { TemplateStarter } from './template-starter';

const templates: ProgrammeTemplateDto[] = [
  { id: 'stamp_card', programType: 'LP-01', suggested: { stampThreshold: 8 }, requiredInputs: ['rewardId', 'stampExpiryDays'], overridable: ['stampThreshold', 'minimumPurchaseAmount'] },
  { id: 'spend_and_earn', programType: 'LP-03', suggested: { pointsPerCurrencyUnit: '1' }, requiredInputs: [], overridable: ['pointsPerCurrencyUnit', 'pointsPerCheckin'] },
];
const locales = { en, es, fr, ar } as unknown as Record<string, { programmes: { templates: Record<string, unknown> } }>;
const keys = (v: unknown, p = ''): string[] => (v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => keys(x, p ? `${p}.${k}` : k)) : [p]);
const form = (o: Record<string, string>) => ({ get: (k: string) => (k in o ? o[k]! : null) });

describe('template starter (CONT-02)', () => {
  it('renders a card per template with required fields marked and a reward chooser', () => {
    render(<NextIntlClientProvider locale="en" timeZone="UTC" messages={{ loyalty: en }}><TemplateStarter templates={templates} rewards={[{ id: 'r1', name: 'Free coffee' }]} /></NextIntlClientProvider>);
    expect(screen.getByTestId('template-stamp_card')).toBeInTheDocument();
    expect(screen.getByTestId('template-spend_and_earn')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Free coffee' })).toBeInTheDocument();
    expect(screen.getAllByText(/\(required\)/)).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Create draft' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /activate/i })).toBeNull();
  });
  it('renders nothing when no template is available', () => {
    const { container } = render(<NextIntlClientProvider locale="en" timeZone="UTC" messages={{ loyalty: en }}><TemplateStarter templates={[]} rewards={[]} /></NextIntlClientProvider>);
    expect(container).toBeEmptyDOMElement();
  });
  it('has identical message keys in every language', () => {
    const base = keys(locales.en!.programmes.templates).sort();
    for (const [loc, m] of Object.entries(locales)) expect(keys(m.programmes.templates).sort(), loc).toEqual(base);
  });
});

describe('buildTemplateInput', () => {
  it('keeps only known non-blank fields, whole numbers as numbers, decimals and ids as strings', () => {
    expect(buildTemplateInput(form({ rewardId: 'abc', stampExpiryDays: '90', stampThreshold: '', minimumPurchaseAmount: '2.500', pointsPerCurrencyUnit: '1', status: 'active', templateId: 'x' }))).toEqual({ rewardId: 'abc', stampExpiryDays: 90, minimumPurchaseAmount: '2.500', pointsPerCurrencyUnit: '1' });
  });
  it('passes unparseable whole numbers through as text so the API rejects them', () => {
    expect(buildTemplateInput(form({ pointsPerPurchase: '1e3' }))).toEqual({ pointsPerPurchase: '1e3' });
  });
  it('accepts only safe template ids', () => {
    expect(isTemplateId('stamp_card')).toBe(true);
    for (const bad of ['', '../x', 'a/b', 'A', 'x'.repeat(41)]) expect(isTemplateId(bad)).toBe(false);
  });
});
