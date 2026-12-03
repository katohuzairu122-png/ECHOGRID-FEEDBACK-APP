'use server';

import { revalidatePath } from 'next/cache';
import { ApiError } from '@/lib/api-error';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { buildDesignFromForm, type CardDesignDto, type CardDesignValues } from '@/lib/card-designs';

export interface CardDesignState {
  /** A stable code the screen translates; never raw server text. */
  errorCode?: 'NO_BUSINESS' | 'UNAVAILABLE' | 'INVALID' | 'NOT_ALLOWED' | 'CONFIRM_REQUIRED' | 'FAILED';
  saved?: 'draft' | 'published' | 'archived';
  designId?: string;
  /** Contrast ratios from the API preview. */
  contrast?: { text: number; accent: number };
  /** Plain text from the API's own validation, shown only for INVALID. */
  detail?: string;
}

const PATH = '/dashboard/loyalty/card';
const BASE = '/loyalty-card-designs';

function fail(error: unknown): CardDesignState {
  if (error instanceof ApiError) {
    if (error.status === 404) return { errorCode: 'UNAVAILABLE' };
    if (error.status === 422) return { errorCode: 'INVALID', detail: error.message };
    if (error.status === 403 || error.status === 409) return { errorCode: 'NOT_ALLOWED', detail: error.message };
  }
  return { errorCode: 'FAILED' };
}

/** One action for the designer. `intent`: preview | save | publish | archive. The API validates every design and owns the publish rules. */
export async function cardDesignAction(_prev: CardDesignState, formData: FormData): Promise<CardDesignState> {
  const business = await getActiveBusiness();
  if (!business) return { errorCode: 'NO_BUSINESS' };
  const intent = String(formData.get('intent') ?? '');
  const programmeId = String(formData.get('programmeId') ?? '');
  const designId = String(formData.get('designId') ?? '');
  const opts = { businessId: business.id };

  try {
    if (intent === 'preview') {
      const design: CardDesignValues = buildDesignFromForm(formData);
      const result = await apiFetch<{ contrast: { text: number; accent: number } }>(`${BASE}/preview`, { ...opts, method: 'POST', body: JSON.stringify({ design }) });
      return { contrast: result.contrast };
    }
    if (intent === 'save') {
      const design = buildDesignFromForm(formData);
      const body = JSON.stringify({ design });
      const row = designId
        ? await apiFetch<CardDesignDto>(`${BASE}/${designId}`, { ...opts, method: 'PUT', body })
        : await apiFetch<CardDesignDto>(`${BASE}/programmes/${programmeId}`, { ...opts, method: 'POST', body });
      revalidatePath(PATH);
      return { saved: 'draft', designId: row.id };
    }
    if (intent === 'publish' || intent === 'archive') {
      if (formData.get('confirm') !== 'yes') return { errorCode: 'CONFIRM_REQUIRED' };
      await apiFetch(`${BASE}/${designId}/${intent}`, { ...opts, method: 'POST', body: JSON.stringify({}) });
      revalidatePath(PATH);
      return { saved: intent === 'publish' ? 'published' : 'archived', designId };
    }
    return { errorCode: 'FAILED' };
  } catch (error) {
    return fail(error);
  }
}
