'use server';

import { ApiError } from '@/lib/api-error';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { ASSET_SLOTS } from '@/lib/card-designs';

export interface CardAssetDto { id: string; kind: string; width: number; height: number; status: string }
export interface CardAssetState {
  errorCode?: 'NO_BUSINESS' | 'UNAVAILABLE' | 'INVALID' | 'TOO_LARGE' | 'NO_FILE' | 'FAILED';
  asset?: CardAssetDto;
}

/** Same per-kind limits as the API (OD-34); the API is the authority and re-checks the bytes. This only avoids sending an obviously oversized file. */
const MAX_BYTES: Record<string, number> = { card_logo: 2 * 1024 * 1024, card_background: 3 * 1024 * 1024, reward_image: 3 * 1024 * 1024, card_stamp: 512 * 1024 };
const KINDS = new Set<string>(Object.values(ASSET_SLOTS));
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

/** Uploads one image for a card-design slot through the existing business-asset route (validation, metadata stripping and storage are the API's). */
export async function uploadCardAssetAction(_prev: CardAssetState, formData: FormData): Promise<CardAssetState> {
  const business = await getActiveBusiness();
  if (!business) return { errorCode: 'NO_BUSINESS' };
  const kind = String(formData.get('kind') ?? '');
  const file = formData.get('file');
  if (!KINDS.has(kind)) return { errorCode: 'INVALID' };
  if (!(file instanceof File) || file.size === 0) return { errorCode: 'NO_FILE' };
  if (!TYPES.has(file.type)) return { errorCode: 'INVALID' };
  if (file.size > (MAX_BYTES[kind] ?? 0)) return { errorCode: 'TOO_LARGE' };
  try {
    const asset = await apiFetch<CardAssetDto>(`/business-assets?kind=${kind}`, {
      businessId: business.id, method: 'POST', body: new Uint8Array(await file.arrayBuffer()), headers: { 'Content-Type': file.type },
    });
    return { asset: { id: asset.id, kind: asset.kind, width: asset.width, height: asset.height, status: asset.status } };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 404 || error.status === 503) return { errorCode: 'UNAVAILABLE' };
      if (error.status === 422) return { errorCode: error.code === 'ASSET_TOO_LARGE' ? 'TOO_LARGE' : 'INVALID' };
    }
    return { errorCode: 'FAILED' };
  }
}
