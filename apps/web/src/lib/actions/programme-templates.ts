'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { ApiError } from '@/lib/api-error';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { buildTemplateInput, isTemplateId } from '@/lib/programme-templates';
import type { ProgrammeDto } from '@/lib/loyalty-programmes';

export interface TemplateFormState {
  errorCode?: 'NO_BUSINESS' | 'INVALID' | 'NOT_ALLOWED' | 'FAILED';
  /** Field paths the API reported, for highlighting. */
  fields?: string[];
}

/** Creates a DRAFT programme from a template, then sends the owner to the ordinary programme form to review and activate it explicitly. Never activates. */
export async function createFromTemplateAction(_prev: TemplateFormState, formData: FormData): Promise<TemplateFormState> {
  const business = await getActiveBusiness();
  if (!business) return { errorCode: 'NO_BUSINESS' };
  const templateId = String(formData.get('templateId') ?? '');
  if (!isTemplateId(templateId)) return { errorCode: 'INVALID' };
  let draft: ProgrammeDto;
  try {
    draft = await apiFetch<ProgrammeDto>(`/loyalty/programme-templates/${templateId}/draft`, {
      businessId: business.id,
      method: 'POST',
      body: JSON.stringify({ input: buildTemplateInput(formData) }),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === 'PROGRAM_CONFIG_INVALID') return { errorCode: 'INVALID' };
      if (error.status === 403 || error.status === 409) return { errorCode: 'NOT_ALLOWED' };
    }
    return { errorCode: 'FAILED' };
  }
  revalidatePath('/dashboard/loyalty/programme');
  redirect(`/dashboard/loyalty/programme?edit=${encodeURIComponent(draft.id)}#configure`);
}
