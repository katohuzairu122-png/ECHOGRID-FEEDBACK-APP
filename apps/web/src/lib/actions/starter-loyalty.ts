'use server';

import { revalidatePath } from 'next/cache';
import { starterSetupSchema, STARTER_STEPS, starterIdentitySchema, STARTER_COST_ACCEPTANCE_VERSION, validateProgramConfig } from '@echo-grid-feedback/shared-types';
import { ApiError } from '@/lib/api-error';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';

export interface StarterFormState {
  /** A stable code the screen translates; never raw server text. */
  errorCode?: 'NO_BUSINESS' | 'INVALID' | 'ACCEPTANCE_REQUIRED' | 'OWNER_REQUIRED' | 'ALREADY_ACTIVE' | 'NOT_ALLOWED' | 'FAILED';
  saved?: 'draft' | 'active';
  programmeId?: string;
  rewardId?: string;
  /** What happened to the programme identity: remembered only (card designs off), saved as a card-design draft, or published with the activation. */
  identity?: 'none' | 'selections_only' | 'saved' | 'published';
}

interface StarterResult { programmeId: string; rewardId: string; status: 'draft' | 'active'; identity?: 'none' | 'selections_only' | 'saved' | 'published' }

const uuid = (value: FormDataEntryValue | null): string | undefined => (typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : undefined);
const decimal = (value: FormDataEntryValue | null): number | undefined => {
  const text = String(value ?? '').trim();
  return text === '' ? undefined : Number(text);
};

/**
 * TENTASHIP-D12: save (intent `draft`) or activate (intent `activate`) Tentaship Starter Loyalty. The screen's values are checked with the shared rules for
 * field-level feedback and sent to the API, which validates again and is the only authority (Owner-only activation, the exact approved cost-acceptance
 * version, no displacing an active programme). Activation always saves the draft FIRST, so a refused activation (for example a non-Owner) keeps the work
 * as an inactive draft and the returned ids make the next save an update, never a duplicate.
 */
export async function starterLoyaltyAction(_prev: StarterFormState, formData: FormData): Promise<StarterFormState> {
  const previous = _prev.programmeId && _prev.rewardId ? { programmeId: _prev.programmeId, rewardId: _prev.rewardId } : {};
  const reject = (errorCode: NonNullable<StarterFormState['errorCode']>): StarterFormState => ({ ...previous, errorCode });
  const business = await getActiveBusiness();
  if (!business) return reject('NO_BUSINESS');
  const intent = String(formData.get('intent') ?? '');
  if (intent !== 'draft' && intent !== 'activate') return reject('INVALID');
  const activating = intent === 'activate';
  if (activating && formData.get('accept') !== 'yes') return reject('ACCEPTANCE_REQUIRED');

  const step = STARTER_STEPS.find((id) => id === String(formData.get('step') ?? ''));
  const identityInput = formData.get('programmeName') === null ? undefined : starterIdentitySchema.safeParse({
    programmeName: String(formData.get('programmeName') ?? ''),
    backgroundColor: String(formData.get('backgroundColor') ?? ''),
    textColor: String(formData.get('textColor') ?? ''),
    accentColor: String(formData.get('accentColor') ?? ''),
    ...(uuid(formData.get('logoAssetId')) ? { logoAssetId: uuid(formData.get('logoAssetId')) } : {}),
  });
  if (identityInput && !identityInput.success) return reject('INVALID');
  const draft = starterSetupSchema.safeParse({
    ...(step ? { step } : {}),
    ...(identityInput?.success ? { identity: identityInput.data } : {}),
    pointsPerCurrencyUnit: String(formData.get('pointsPerCurrencyUnit') ?? ''),
    pointsPerCheckin: decimal(formData.get('pointsPerCheckin')) ?? 0,
    reward: {
      name: String(formData.get('rewardName') ?? ''),
      ...(String(formData.get('rewardDescription') ?? '').trim() ? { description: String(formData.get('rewardDescription')) } : {}),
      pointsCost: decimal(formData.get('rewardThreshold')),
    },
    ...(decimal(formData.get('estimatedRewardCost')) !== undefined ? { estimatedRewardCost: decimal(formData.get('estimatedRewardCost')) } : {}),
    activate: false,
  });
  if (!draft.success) return reject('INVALID');
  const checked = validateProgramConfig('LP-03', { pointsPerCurrencyUnit: draft.data.pointsPerCurrencyUnit, pointsPerCheckin: draft.data.pointsPerCheckin }, { currency: business.defaultCurrency });
  if (!checked.ok) return reject('INVALID');

  const rawProgramme = formData.get('programmeId');
  const rawReward = formData.get('rewardId');
  const ids = { programmeId: uuid(rawProgramme), rewardId: uuid(rawReward) };
  if ((rawProgramme && !ids.programmeId) || (rawReward && !ids.rewardId) || Boolean(ids.programmeId) !== Boolean(ids.rewardId)) return reject('INVALID');
  if (previous.programmeId && (ids.programmeId !== previous.programmeId || ids.rewardId !== previous.rewardId)) return reject('INVALID');
  const send = (body: Record<string, unknown>) => apiFetch<StarterResult>('/loyalty/starter', { method: 'POST', businessId: business.id, body: JSON.stringify(body) });
  let saved: StarterResult | undefined;
  try {
    saved = await send({ ...draft.data, ...(ids.programmeId ? { programmeId: ids.programmeId } : {}), ...(ids.rewardId ? { rewardId: ids.rewardId } : {}) });
    if (!activating) { revalidatePath('/dashboard/loyalty/programme'); return { saved: 'draft', programmeId: saved.programmeId, rewardId: saved.rewardId, ...(saved.identity ? { identity: saved.identity } : {}) }; }
    const done = await send({ ...draft.data, activate: true, acceptCosts: STARTER_COST_ACCEPTANCE_VERSION, programmeId: saved.programmeId, rewardId: saved.rewardId });
    revalidatePath('/dashboard/loyalty/programme');
    revalidatePath('/dashboard/loyalty');
    return { saved: 'active', programmeId: done.programmeId, rewardId: done.rewardId, ...(done.identity ? { identity: done.identity } : {}) };
  } catch (error) {
    const keep = saved ? { programmeId: saved.programmeId, rewardId: saved.rewardId } : ids.programmeId && ids.rewardId ? { programmeId: ids.programmeId, rewardId: ids.rewardId } : previous;
    if (error instanceof ApiError) {
      if (error.code === 'STARTER_COST_ACCEPTANCE_REQUIRED') return { errorCode: 'ACCEPTANCE_REQUIRED', ...keep };
      if (error.code === 'STARTER_PROGRAMME_ALREADY_ACTIVE') return { errorCode: 'ALREADY_ACTIVE', ...keep };
      if (error.code === 'PROGRAM_OWNER_REQUIRED') return { errorCode: 'OWNER_REQUIRED', ...keep };
      if (error.code === 'PROGRAM_CONFIG_INVALID' || error.code === 'CARD_DESIGN_INVALID') return { errorCode: 'INVALID', ...keep };
      if (error.status === 403 || error.status === 409) return { errorCode: 'NOT_ALLOWED', ...keep };
    }
    return { errorCode: 'FAILED', ...keep };
  }
}
