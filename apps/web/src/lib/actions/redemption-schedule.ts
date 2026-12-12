'use server';
import { revalidatePath } from 'next/cache';
import type { ProgrammeRedemptionScheduleView, RedemptionAvailability, RedemptionSchedule } from '@echo-grid-feedback/shared-types';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';

export async function editRedemptionSchedule(programmeId: string, schedule: RedemptionSchedule, preview: boolean) {
  const business = await getActiveBusiness();
  if (!business || !/^[0-9a-f-]{36}$/i.test(programmeId)) return { error: true } as const;
  const path = `/loyalty/programmes/${programmeId}/redemption-schedule`;
  try {
    if (preview) {
      const availability = await apiFetch<RedemptionAvailability>(path + '/preview', {
        method: 'POST', businessId: business.id, body: JSON.stringify(schedule),
      });
      return { availability } as const;
    }
    const saved = await apiFetch<ProgrammeRedemptionScheduleView>(path, {
      method: 'PUT', businessId: business.id, body: JSON.stringify(schedule),
    });
    revalidatePath('/dashboard/loyalty/programme');
    return { availability: saved.availability } as const;
  } catch {
    return { error: true } as const;
  }
}
