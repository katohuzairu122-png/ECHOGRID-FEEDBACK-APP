import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { CustomerCapacityDto, EntitlementViewDto } from '@echo-grid-feedback/shared-types';
import enDashboard from '../../../messages/en/dashboard.json';
import frDashboard from '../../../messages/fr/dashboard.json';
import esDashboard from '../../../messages/es/dashboard.json';
import arDashboard from '../../../messages/ar/dashboard.json';
import { CustomerCapacityCard } from './customer-capacity-card';
import { PlanFeaturesPanel } from './plan-features-panel';
import { GATED_FEATURE_ORDER } from '@/lib/entitlement-presentation';

const bundles = { en: enDashboard, fr: frDashboard, es: esDashboard, ar: arDashboard } as const;
const wrap = (locale: keyof typeof bundles, node: React.ReactNode) => render(
  <NextIntlClientProvider locale={locale} messages={{ dashboard: bundles[locale] }}><div dir={locale === 'ar' ? 'rtl' : 'ltr'}>{node}</div></NextIntlClientProvider>,
);
const noCap: CustomerCapacityDto = { count: 0, limit: null, remaining: null, percentConsumed: null, level: null, thresholds: null, enforced: false, upgradeTo: null };
const view = (planKey: string | null, states: Record<string, EntitlementViewDto['features'][number]>, subscription: EntitlementViewDto['subscription'] = 'active'): EntitlementViewDto =>
  ({ planKey, subscription, features: GATED_FEATURE_ORDER.map((f) => states[f] ?? { feature: f, state: 'locked_subscription', minimumPlan: 'growth' }), capacity: noCap });
const ft = (feature: string, state: EntitlementViewDto['features'][number]['state'], minimumPlan: string | null) => ({ feature, state, minimumPlan });
const item = (container: HTMLElement, feature: string) => container.querySelector(`[data-feature="${feature}"]`) as HTMLElement;

describe('ENT-UX-01 locked feature panel', () => {
  it('Free: locked capabilities show lock, required plan and an upgrade link; non-purchasable states never offer an upgrade', () => {
    const v = view('free', {
      sandbox: ft('sandbox', 'unavailable', null),
      automation_workflows: ft('automation_workflows', 'control_inactive', null),
      marketing_sms: ft('marketing_sms', 'provider_missing', null),
      loyalty_programmes: ft('loyalty_programmes', 'locked_subscription', 'starter'),
    });
    const { container } = wrap('en', <PlanFeaturesPanel view={v} />);
    const locked = item(container, 'loyalty_programmes');
    expect(within(locked).getByText('Locked')).toBeInTheDocument();
    expect(within(locked).getByText('Requires the Starter plan or higher.')).toBeInTheDocument();
    expect(within(locked).getByRole('link', { name: 'See plans' })).toHaveAttribute('href', '#plans');
    for (const f of ['sandbox', 'automation_workflows', 'marketing_sms']) expect(within(item(container, f)).queryByRole('link')).toBeNull();
    expect(within(item(container, 'sandbox')).getByText('Not available')).toBeInTheDocument();
    expect(within(item(container, 'automation_workflows')).getByText('Not yet enabled')).toBeInTheDocument();
    expect(within(item(container, 'marketing_sms')).getByText('Needs setup')).toBeInTheDocument();
  });
  it('included capabilities are normal weight and carry no upgrade action; locked ones are faint', () => {
    const { container } = wrap('en', <PlanFeaturesPanel view={view('growth', { loyalty_programmes: ft('loyalty_programmes', 'available', 'starter') })} />);
    const ok = item(container, 'loyalty_programmes');
    expect(ok.className).not.toContain('opacity-60');
    expect(within(ok).getByText('Included')).toBeInTheDocument();
    expect(within(ok).queryByRole('link')).toBeNull();
    expect(item(container, 'sandbox').className).toContain('opacity-60');
  });
  it('shows the plan context and carries no price or payment detail', () => {
    for (const planKey of ['free', 'starter', 'growth', 'business', 'enterprise']) {
      const { container, unmount } = wrap('en', <PlanFeaturesPanel view={view(planKey, {})} />);
      expect(container.textContent).not.toMatch(/\$|USD|price|cents|card number/i);
      expect(container.textContent).toContain('Current plan:');
      unmount();
    }
  });
  it('renders every gated capability in all four languages with no missing message keys', () => {
    for (const locale of ['en', 'fr', 'es', 'ar'] as const) {
      const { container, unmount } = wrap(locale, <PlanFeaturesPanel view={view('starter', {})} />);
      expect(container.querySelectorAll('[data-feature]')).toHaveLength(GATED_FEATURE_ORDER.length);
      expect(container.textContent).not.toMatch(/dashboard\.billing/);
      unmount();
    }
  });
  it('Arabic renders right-to-left with translated copy', () => {
    const { container } = wrap('ar', <PlanFeaturesPanel view={view('growth', {})} />);
    expect(container.querySelector('[dir="rtl"]')).not.toBeNull();
    expect(screen.getAllByText('مقفل').length).toBeGreaterThan(0);
  });
});

describe('CAP-UX-01 capacity card', () => {
  const cap = (count: number, level: CustomerCapacityDto['level']): CustomerCapacityDto => ({
    count, limit: 150, remaining: Math.max(0, 150 - count), percentConsumed: Math.min(100, Math.floor((count * 100) / 150)), level,
    thresholds: { warning: 120, upgrade: 135, prominent: 143, reached: 150 }, enforced: false, upgradeTo: 'growth',
  });
  it('shows count, limit, remaining and percentage, and no upgrade prompt below 90 percent', () => {
    wrap('en', <CustomerCapacityCard capacity={cap(120, 'warning')} />);
    expect(screen.getByText('120 of 150 customers enrolled')).toBeInTheDocument();
    expect(screen.getByText('30 places remaining (80% used).')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '80');
    expect(screen.queryByRole('link', { name: 'See plans' })).toBeNull();
    expect(screen.getByText('Existing customers keep their membership, balance and rewards.'.replace('Existing customers', 'Customers who are already enrolled'))).toBeInTheDocument();
  });
  it('recommends the Growth upgrade from 135 customers and at the limit', () => {
    for (const [count, level] of [[135, 'upgrade_recommended'], [143, 'prominent_warning'], [150, 'reached']] as const) {
      const { unmount } = wrap('en', <CustomerCapacityCard capacity={cap(count, level)} />);
      expect(screen.getByText(/Move to the Growth plan to enrol more customers\./)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'See plans' })).toHaveAttribute('href', '#plans');
      unmount();
    }
  });
  it('plans without an enforced limit show only the count, never "unlimited"', () => {
    const { container } = wrap('en', <CustomerCapacityCard capacity={{ ...noCap, count: 500 }} />);
    expect(screen.getByText('500 customers enrolled')).toBeInTheDocument();
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(container.textContent?.toLowerCase()).not.toContain('unlimited');
  });
  it('renders in all four languages', () => {
    for (const locale of ['en', 'fr', 'es', 'ar'] as const) {
      const { container, unmount } = wrap(locale, <CustomerCapacityCard capacity={cap(150, 'reached')} />);
      expect(container.textContent).not.toMatch(/dashboard\.billing/);
      expect(container.textContent).toContain('150');
      unmount();
    }
  });
});
