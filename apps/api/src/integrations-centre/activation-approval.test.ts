import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkActivationApproval, isProviderActivationApproved, PROVIDER_ACTIVATION_APPROVALS, type ProviderActivationApproval } from './activation-approval';
import { INTEGRATION_CATALOGUE } from './integration-catalogue';
import { transition } from './integration-registry';

const good = (over: Partial<ProviderActivationApproval> = {}): ProviderActivationApproval => ({
  providerId: 'email_resend', approvedBy: 'owner', approvedAt: '2026-12-10T09:00:00Z', monthlyCostCeilingCents: 5000, usageLimit: { unit: 'messages', perMonth: 10000 },
  credentialRef: 'resend_prod_key', liveActivation: true, demandEvidence: 'Three businesses requested email campaigns.', ...over,
});
const check = (a: ProviderActivationApproval[], id = 'email_resend') => checkActivationApproval(INTEGRATION_CATALOGUE, id, a);

describe('CCP-OD-05 paid-provider activation policy', () => {
  it('approves nothing today: every catalogue provider is unapproved', () => {
    expect(PROVIDER_ACTIVATION_APPROVALS).toEqual([]);
    for (const p of INTEGRATION_CATALOGUE) expect(isProviderActivationApproved(INTEGRATION_CATALOGUE, p.id)).toBe(false);
  });
  it('a complete approval record passes; each missing element is named and refused', () => {
    expect(check([good()])).toEqual({ ok: true, problems: [] });
    expect(check([good({ approvedBy: ' ' })]).problems).toEqual(['approver_missing']);
    expect(check([good({ approvedAt: 'yesterday' })]).problems).toEqual(['approval_date_invalid']);
    expect(check([good({ monthlyCostCeilingCents: 0 })]).problems).toEqual(['cost_not_approved']);
    expect(check([good({ monthlyCostCeilingCents: 1.5 })]).problems).toEqual(['cost_not_approved']);
    expect(check([good({ usageLimit: { unit: 'messages', perMonth: 0 } })]).problems).toEqual(['usage_limit_missing']);
    expect(check([good({ usageLimit: { unit: '', perMonth: 5 } })]).problems).toEqual(['usage_limit_missing']);
    expect(check([good({ liveActivation: false as unknown as true })]).problems).toEqual(['live_activation_not_explicit']);
    expect(check([good({ demandEvidence: '' })]).problems).toEqual(['demand_evidence_missing']);
  });
  it('a credential must be a reference name, never a secret-shaped value', () => {
    for (const bad of ['sk_live_abcdefghijklmnop', 'Bearer abc', 'x', 'https://u:p@host', ['AKIA', 'ABCDEFGHIJKLMNOP'].join('')]) expect(check([good({ credentialRef: bad })]).problems).toEqual(['credential_reference_invalid']);
  });
  it('is per provider: an approval for one never activates another; duplicates are ambiguous and refused', () => {
    expect(check([good()], 'sms_twilio').problems).toEqual(['no_approval']);
    expect(check([good(), good()]).problems).toEqual(['no_approval']);
  });
  it('money-moving and unknown providers can never be approved, even with a complete record', () => {
    expect(check([good({ providerId: 'payments_stripe' })], 'payments_stripe').problems).toEqual(['money_provider_blocked']);
    expect(check([good({ providerId: 'nope' })], 'nope').problems).toEqual(['unknown_provider']);
  });
});

describe('CCP-OD-05 nothing activates automatically', () => {
  it('every external provider is paid or money-blocked, so the registry refuses activation without the Owner flag', () => {
    for (const p of INTEGRATION_CATALOGUE) {
      expect(p.paid).toBe(true);
      const pending = transition(INTEGRATION_CATALOGUE, { providerId: p.id, state: 'pending_owner_activation', credentialRef: 'some_ref' }, 'activate');
      expect(pending.ok).toBe(false);
      expect(pending.refusal).toBe(p.movesMoney ? 'money_provider_blocked' : 'owner_activation_required');
    }
  });
  it('the business-facing service and routes never pass the Owner activation flag or expose activate', () => {
    const code = (f: string): string => readFileSync(`${process.cwd()}/src/integrations-centre/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const svc = code('integration.service.ts');
    const routes = code('integration.routes.ts');
    expect(svc).not.toMatch(/ownerActivation:\s*true/);
    expect(routes).not.toMatch(/['"`]activate['"`]\s*[,\]]/);
  });
  it('the shipped message provider is the synthetic one and contacts nobody', () => {
    const src = readFileSync(`${process.cwd()}/src/communications/message-provider.ts`, 'utf8');
    expect(src).toContain("readonly name = 'synthetic'");
    expect(src).not.toMatch(/fetch\(|api\.resend|twilio/i);
  });
});
