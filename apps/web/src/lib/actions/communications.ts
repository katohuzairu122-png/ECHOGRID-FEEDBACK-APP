'use server';

import { revalidatePath } from 'next/cache';
import { ApiError } from '@/lib/api-error';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { CAMPAIGN_CHANNELS, CAMPAIGN_SEGMENTS, localDateTimeToIso, type EstimateDto, type PreviewDto } from '@/lib/communications';

export interface CommunicationActionState {
  /** A stable code the screen translates; never raw server text. */
  errorCode?: 'NO_BUSINESS' | 'UNAVAILABLE' | 'INVALID' | 'NOT_ALLOWED' | 'CONFIRM_REQUIRED' | 'BAD_TIME' | 'FAILED';
  done?: 'preview' | 'estimate' | 'create' | 'schedule' | 'cancel' | 'dispatch_synthetic' | 'policy';
  preview?: PreviewDto;
  estimate?: EstimateDto;
  /** Result of a synthetic run: nothing reaches a customer. */
  run?: { sent: number; blocked: number; failed: number; retrying: number; completed: boolean };
}

const PATH = '/dashboard/loyalty/communications';
const fail = (error: unknown): CommunicationActionState => {
  if (error instanceof ApiError) {
    if (error.status === 404) return { errorCode: 'UNAVAILABLE' };
    if (error.status === 422 || error.status === 400) return { errorCode: 'INVALID' };
    if (error.status === 403 || error.status === 409) return { errorCode: 'NOT_ALLOWED' };
  }
  return { errorCode: 'FAILED' };
};

function draftFrom(formData: FormData) {
  const channel = String(formData.get('channel') ?? '');
  const audienceKind = String(formData.get('audience') ?? 'all_members');
  const segment = String(formData.get('segment') ?? '');
  if (!(CAMPAIGN_CHANNELS as readonly string[]).includes(channel)) return null;
  const audience = audienceKind === 'rfm_segment' ? ((CAMPAIGN_SEGMENTS as readonly string[]).includes(segment) ? { kind: 'rfm_segment', segment } : null) : { kind: 'all_members' };
  if (!audience) return null;
  const subject = String(formData.get('subject') ?? '').trim();
  return { name: String(formData.get('name') ?? ''), channel, ...(channel === 'email' && subject ? { subject } : {}), body: String(formData.get('body') ?? ''), audience };
}

/** One action for the Communications screen. Preview and estimate read only; scheduling and the run use the SYNTHETIC provider (a real provider is a separate Owner authorisation). Cancel and run need confirm=yes. */
export async function communicationAction(_prev: CommunicationActionState, formData: FormData): Promise<CommunicationActionState> {
  const business = await getActiveBusiness();
  if (!business) return { errorCode: 'NO_BUSINESS' };
  const intent = String(formData.get('intent') ?? '');
  const id = String(formData.get('id') ?? '');
  const ctx = { businessId: business.id } as const;
  try {
    switch (intent) {
      case 'preview':
      case 'estimate':
      case 'create': {
        const draft = draftFrom(formData);
        if (!draft) return { errorCode: 'INVALID' };
        if (intent === 'preview') return { done: 'preview', preview: await apiFetch<PreviewDto>('/communications/campaigns/preview', { ...ctx, method: 'POST', body: JSON.stringify(draft) }) };
        if (intent === 'estimate') return { done: 'estimate', estimate: await apiFetch<EstimateDto>('/communications/campaigns/estimate', { ...ctx, method: 'POST', body: JSON.stringify({ channel: draft.channel, audience: draft.audience }) }) };
        await apiFetch('/communications/campaigns', { ...ctx, method: 'POST', body: JSON.stringify(draft) });
        revalidatePath(PATH);
        return { done: 'create' };
      }
      case 'schedule': {
        if (!/^[0-9a-f-]{36}$/.test(id)) return { errorCode: 'INVALID' };
        const at = localDateTimeToIso(String(formData.get('at') ?? ''), business.defaultTimezone);
        if (!at || new Date(at).getTime() <= Date.now()) return { errorCode: 'BAD_TIME' };
        await apiFetch(`/communications/campaigns/${id}/schedule`, { ...ctx, method: 'POST', body: JSON.stringify({ at }) });
        revalidatePath(PATH);
        return { done: 'schedule' };
      }
      case 'cancel':
      case 'dispatch_synthetic': {
        if (!/^[0-9a-f-]{36}$/.test(id)) return { errorCode: 'INVALID' };
        if (formData.get('confirm') !== 'yes') return { errorCode: 'CONFIRM_REQUIRED' };
        const slug = intent === 'cancel' ? 'cancel' : 'dispatch';
        const res = await apiFetch<{ sent?: number; blocked?: number; failed?: number; retrying?: number; completed?: boolean }>(`/communications/campaigns/${id}/${slug}`, { ...ctx, method: 'POST', body: JSON.stringify({ confirm: true }) });
        revalidatePath(PATH);
        return intent === 'cancel' ? { done: 'cancel' } : { done: 'dispatch_synthetic', run: { sent: res.sent ?? 0, blocked: res.blocked ?? 0, failed: res.failed ?? 0, retrying: res.retrying ?? 0, completed: res.completed === true } };
      }
      case 'policy': {
        const max = Number(formData.get('frequencyMax'));
        const hours = Number(formData.get('frequencyWindowHours'));
        const channels = formData.getAll('enabledChannels').map(String).filter((c) => (CAMPAIGN_CHANNELS as readonly string[]).includes(c));
        if (!Number.isInteger(max) || !Number.isInteger(hours)) return { errorCode: 'INVALID' };
        await apiFetch('/communications/policy', { ...ctx, method: 'PUT', body: JSON.stringify({ frequencyMax: max, frequencyWindowHours: hours, enabledChannels: channels }) });
        revalidatePath(PATH);
        return { done: 'policy' };
      }
      default:
        return { errorCode: 'INVALID' };
    }
  } catch (error) {
    return fail(error);
  }
}
