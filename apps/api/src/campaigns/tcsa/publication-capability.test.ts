import { describe, expect, it } from 'vitest';
import { capabilityOf } from './publication';
import type { CampaignDefinition } from './template-registry';

const c = (template: string) => ({ campaign: { template, version: 1, terms: {} } as unknown as CampaignDefinition });

describe('TCSA-09 metered capability of a publication', () => {
  it('maps each template family to its Owner-approved allowance', () => {
    expect(capabilityOf({ surveyId: 's' })).toBe('survey_publish');
    expect(capabilityOf(c('repeat_purchase'))).toBe('campaign_publish');
    expect(capabilityOf(c('minimum_spend'))).toBe('campaign_publish');
    expect(capabilityOf(c('product_promotion'))).toBe('product_promotion');
    expect(capabilityOf(c('product_trial'))).toBe('campaign_trial');
    expect(capabilityOf(c('referral'))).toBe('referral_ticket');
    expect(capabilityOf(c('product_referral'))).toBe('referral_ticket');
    expect(capabilityOf({ surveyId: 's', ...c('purchase_feedback') })).toBe('combined_campaign');
  });
});
