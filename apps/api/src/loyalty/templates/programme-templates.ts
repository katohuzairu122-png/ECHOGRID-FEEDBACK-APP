/**
 * CCP-03: loyalty programme templates.
 *
 * A template is a starting point for a programme CONFIGURATION, never a second engine: instantiation produces a candidate config for one of
 * the existing available programme types and runs it through the existing `validateProgramConfig`, so a template can never create a
 * configuration the programme engines would refuse. Fields the platform requires the business to state explicitly (reward, stamp expiry) are
 * listed as required inputs and are never defaulted. Templates carry no prices, no currency amounts and no brand names. Pure and
 * deterministic; the caller creates the actual programme draft through the existing programme service.
 */
import { isProgramAvailable, validateProgramConfig, type LoyaltyProgramType, type ProgramConfigIssue } from '@echo-grid-feedback/shared-types';

export type TemplateId = 'stamp_card' | 'fixed_points_per_purchase' | 'spend_and_earn';

export interface ProgrammeTemplate {
  readonly id: TemplateId;
  readonly programType: LoyaltyProgramType;
  /** Values the template suggests; the business may override any of them. */
  readonly suggested: Readonly<Record<string, string | number>>;
  /** Fields the business MUST supply; never defaulted. */
  readonly requiredInputs: readonly string[];
  /** Fields the business may override. Anything else in the input is refused. */
  readonly overridable: readonly string[];
}

export const PROGRAMME_TEMPLATES: readonly ProgrammeTemplate[] = Object.freeze([
  { id: 'stamp_card', programType: 'LP-01', suggested: { stampThreshold: 8 }, requiredInputs: ['rewardId', 'stampExpiryDays'], overridable: ['stampThreshold', 'minimumPurchaseAmount'] },
  { id: 'fixed_points_per_purchase', programType: 'LP-02', suggested: { pointsPerPurchase: 10 }, requiredInputs: [], overridable: ['pointsPerPurchase', 'minimumPurchaseAmount', 'pointsPerCheckin'] },
  { id: 'spend_and_earn', programType: 'LP-03', suggested: { pointsPerCurrencyUnit: '1' }, requiredInputs: [], overridable: ['pointsPerCurrencyUnit', 'pointsPerCheckin'] },
]);

export type InstantiateResult =
  | { ok: true; programType: LoyaltyProgramType; config: Record<string, unknown> }
  | { ok: false; errors: readonly ProgramConfigIssue[] };

const refuse = (path: string, code: string, message: string): InstantiateResult => ({ ok: false, errors: [{ path, code, message }] });

export function listTemplates(): readonly ProgrammeTemplate[] {
  return PROGRAMME_TEMPLATES.filter((t) => isProgramAvailable(t.programType));
}

export function instantiateTemplate(id: string, input: Record<string, unknown>, context: { currency: string }): InstantiateResult {
  const template = PROGRAMME_TEMPLATES.find((t) => t.id === id);
  if (!template || !isProgramAvailable(template.programType)) return refuse('template', 'TEMPLATE_UNAVAILABLE', 'This template is not available.');
  const allowed = new Set([...template.overridable, ...template.requiredInputs]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) return refuse(key, 'FIELD_NOT_ALLOWED', 'This field cannot be set through a template.');
  }
  for (const key of template.requiredInputs) {
    if (!(key in input) || input[key] === undefined) return refuse(key, 'REQUIRED_INPUT', 'This value must be stated explicitly.');
  }
  const candidate: Record<string, unknown> = { ...template.suggested, ...input };
  if (template.programType === 'LP-01') candidate.resetPolicy = 'on_completion';
  const result = validateProgramConfig(template.programType, candidate, context);
  return result.ok ? { ok: true, programType: template.programType, config: result.config } : result;
}
