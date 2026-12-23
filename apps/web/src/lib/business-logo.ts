import 'server-only';
import { cache } from 'react';
import { apiFetch } from './api-client';
import { publicMediaUrl } from './public-media';
import { getPostEligibility } from './business-posts';
import type { PublicProfileState } from './business-public-profile-types';

/**
 * The business's own logo for its account surfaces (menu header, Serve customers). The published logo comes first (the same authoritative source
 * the Community identity card uses), then the logo saved in the business profile. A missing logo, a refused read (no permission) or a failed read
 * returns null and the surface shows the initials fallback, never an invented picture and never an error.
 */
export const getBusinessLogoUrl = cache(async (businessId: string): Promise<string | null> => {
  const published = publicMediaUrl((await getPostEligibility(businessId).catch(() => null))?.identity?.logoAssetId);
  if (published) return published;
  try {
    const profile = await apiFetch<PublicProfileState>('/business-profile', { businessId });
    return publicMediaUrl(profile.open?.input.presentation?.logoAssetId);
  } catch {
    return null;
  }
});
