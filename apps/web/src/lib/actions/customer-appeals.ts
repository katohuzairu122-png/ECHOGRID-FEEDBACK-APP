'use server';

import { revalidatePath } from 'next/cache';
import { customerApiFetch } from '@/lib/customer-api-client';
import { ApiError } from '@/lib/api-client';

export type SanctionAppealState = { submitted?: boolean; error?: 'invalid' | 'duplicate' | 'unavailable' };

const PATH = '/loyalty/dashboard/appeals';

/** The API checks that the sanction belongs to the signed-in customer, allows one appeal per sanction and answers 404 while appeals are off. */
export async function submitSanctionAppealAction(sanctionId: string, _previous: SanctionAppealState, formData: FormData): Promise<SanctionAppealState> {
  const statement = String(formData.get('statement') ?? '').trim();
  if (statement.length < 10 || statement.length > 1000) return { error: 'invalid' };
  try {
    await customerApiFetch('/customer-sanction-appeals', { method: 'POST', body: JSON.stringify({ sanctionId, statement }), cache: 'no-store' }, PATH);
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) return { error: 'duplicate' };
    if (err instanceof ApiError && err.status === 400) return { error: 'invalid' };
    return { error: 'unavailable' };
  }
  revalidatePath(PATH);
  return { submitted: true };
}
