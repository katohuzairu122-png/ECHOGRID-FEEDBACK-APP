'use server';

import { revalidatePath } from 'next/cache';
import { colourContrast, STARTER_MIN_ACCENT_CONTRAST, STARTER_MIN_TEXT_CONTRAST } from '@echo-grid-feedback/shared-types';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';

export interface BusinessColoursState { status?: 'saved' | 'error' }

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * D12-MASTER-R02A (PROF-01): save the business-level colours. The same readability rules the API enforces are checked first for field-level feedback; the
 * API (`PUT /business-appearance`, `business:manage_settings`, business-wide) re-validates and stays the only authority. Colours only; nothing else changes.
 */
export async function saveBusinessColoursAction(_prev: BusinessColoursState, formData: FormData): Promise<BusinessColoursState> {
  const business = await getActiveBusiness();
  if (!business) return { status: 'error' };
  const primaryColor = String(formData.get('primaryColor') ?? '');
  const secondaryColor = String(formData.get('secondaryColor') ?? '');
  const accentColor = String(formData.get('accentColor') ?? '');
  if (![primaryColor, secondaryColor, accentColor].every((v) => HEX.test(v))) return { status: 'error' };
  if (colourContrast(secondaryColor, primaryColor) < STARTER_MIN_TEXT_CONTRAST || colourContrast(accentColor, primaryColor) < STARTER_MIN_ACCENT_CONTRAST) return { status: 'error' };
  try {
    await apiFetch('/business-appearance', { method: 'PUT', businessId: business.id, body: JSON.stringify({ primaryColor, secondaryColor, accentColor }) });
  } catch {
    return { status: 'error' };
  }
  revalidatePath('/dashboard/settings');
  revalidatePath('/dashboard/loyalty/starter');
  return { status: 'saved' };
}
