'use server';
import { revalidatePath } from 'next/cache';
import type { ProgrammeRedemptionScheduleView, RedemptionAvailability, RedemptionSchedule, RedemptionScheduleScope } from '@echo-grid-feedback/shared-types';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';

function scopeQuery(scope: RedemptionScheduleScope) {
  const q = new URLSearchParams();
  if (scope.rewardId) q.set('rewardId', scope.rewardId);
  if (scope.branchId) q.set('branchId', scope.branchId);
  return q.size ? '?' + q.toString() : '';
}

export async function loadRedemptionSchedule(programmeId: string, scope: RedemptionScheduleScope) {
  const business = await getActiveBusiness();
  if (!business || !/^[0-9a-f-]{36}$/i.test(programmeId)) return null;
  return apiFetch<ProgrammeRedemptionScheduleView>(
    `/loyalty/programmes/${programmeId}/redemption-schedule${scopeQuery(scope)}`, { businessId: business.id },
  ).catch(() => null);
}

export async function editRedemptionSchedule(programmeId: string, schedule: RedemptionSchedule | null, preview: boolean, scope: RedemptionScheduleScope) {
  const business = await getActiveBusiness();
  if (!business || !/^[0-9a-f-]{36}$/i.test(programmeId)) return { error: true } as const;
  const path = `/loyalty/programmes/${programmeId}/redemption-schedule`;
  try {
    if (preview) {
      const availability = await apiFetch<RedemptionAvailability>(path + '/preview' + scopeQuery(scope), {
        method: 'POST', businessId: business.id, body: JSON.stringify(schedule),
      });
      return { availability } as const;
    }
    const saved = await apiFetch<ProgrammeRedemptionScheduleView>(path + scopeQuery(scope), {
      method: 'PUT', businessId: business.id, body: JSON.stringify(schedule),
    });
    revalidatePath('/dashboard/loyalty/programme');
    return { availability: saved.availability, saved } as const;
  } catch {
    return { error: true } as const;
  }
}
