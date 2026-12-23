import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import dashboard from '../../../messages/en/dashboard.json';
import type { TcsaUsage, TcsaUsageCapability } from '@/lib/tcsa-types';
import { UsagePanel } from './usage-panel';

const cap = (capability: TcsaUsageCapability['capability'], allowance: number | null, consumed = 0): TcsaUsageCapability => ({ capability, available: allowance !== null, allowance, consumed, remaining: allowance === null ? null : Math.max(0, allowance - consumed) });
const usage = (over: Partial<TcsaUsage> = {}): TcsaUsage => ({
  planKey: 'growth', resetsAt: '2027-01-01T00:00:00.000Z', upgradeEligible: false, usageExpansionEligible: false, enterpriseContractual: false,
  capabilities: [cap('survey_publish', 15, 4), cap('campaign_publish', 10), cap('campaign_trial', 5), cap('referral_ticket', 5), cap('product_promotion', 10, 10), cap('combined_campaign', null)], ...over,
});
const ui = (u: Parameters<typeof UsagePanel>[0]['usage']) => render(<NextIntlClientProvider locale="en" messages={{ dashboard }}><UsagePanel usage={u} /></NextIntlClientProvider>);

describe('UsagePanel (TCSA-09B)', () => {
  it('shows allowance, used and remaining per capability and marks a capability outside the package', () => {
    ui({ status: 'ready', data: usage() });
    const row = within(screen.getByTestId('usage-survey_publish'));
    expect(row.getByText('15')).toBeTruthy(); expect(row.getByText('4')).toBeTruthy(); expect(row.getByText('11')).toBeTruthy();
    expect(within(screen.getByTestId('usage-product_promotion')).getAllByText('0').length).toBe(1);
    expect(within(screen.getByTestId('usage-combined_campaign')).getByText(dashboard.campaigns.usage.notIncluded)).toBeTruthy();
  });
  it('states contractual allowances, upgrade and expansion eligibility only when the API says so, and never prints a price', () => {
    ui({ status: 'ready', data: usage({ enterpriseContractual: true, upgradeEligible: true, usageExpansionEligible: true }) });
    expect(screen.getByText(dashboard.campaigns.usage.contractual)).toBeTruthy();
    expect(screen.getByText(dashboard.campaigns.usage.upgrade)).toBeTruthy();
    expect(screen.getByText(dashboard.campaigns.usage.expansion)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/[$€£]|KWD|USD/);
  });
  it('says unavailable when the read failed (never zero), and renders nothing while the feature is off', () => {
    const a = ui({ status: 'unavailable' });
    expect(screen.getByTestId('usage-unavailable').textContent).toBe(dashboard.campaigns.usage.unavailable);
    a.unmount();
    const { container } = ui({ status: 'off' });
    expect(container.firstChild).toBeNull();
  });
});
