'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { apiFetch } from '@/lib/api-client';

/** Administrator verification decisions (OD-33). The API decides who may act (platform admin with `verification:review`), separation of duties and the allowed transition. */
const DECISIONS = ['start_review', 'request_more_information', 'verify', 'reject', 'restrict', 'revoke', 'reopen'] as const;

export async function decideBusinessVerificationAction(businessId: string, formData: FormData): Promise<void> {
  const decision = String(formData.get('decision') ?? '');
  const reasonCode = String(formData.get('reasonCode') ?? '').trim();
  const reasonNote = String(formData.get('reasonNote') ?? '').trim();
  const version = Number(formData.get('version'));
  const base = `/platform/business-verifications/${businessId}`;
  if (!(DECISIONS as readonly string[]).includes(decision) || !Number.isInteger(version) || version < 0) redirect(`${base}?error=invalid`);
  try {
    await apiFetch(`/platform/business-verifications/${businessId}/decisions`, {
      method: 'POST',
      body: JSON.stringify({ decision, reasonCode: reasonCode || null, reasonNote: reasonNote || null, expectedVersion: version }),
    });
  } catch {
    redirect(`${base}?error=failed`);
  }
  revalidatePath(base);
  revalidatePath('/platform/business-verifications');
  redirect(`${base}?updated=1`);
}
