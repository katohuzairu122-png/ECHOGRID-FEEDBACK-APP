'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';

const inbox = '/dashboard/network/inquiries';
const catalogue = '/dashboard/network/catalogue';
const value = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

export async function saveCommercialContacts(form: FormData) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const fields = Object.fromEntries(['telephone', 'email', 'whatsapp', 'website', 'address'].map((field) => [
    field, form.has(`publish_${field}`) ? { publish: true, value: value(form, field) } : { publish: false },
  ]));
  try {
    await apiFetch('/b2b/catalogue/contacts', { businessId: business.id, method: 'PUT', body: JSON.stringify({ ...fields, version: Number(value(form, 'version')) }) });
  } catch (error) {
    rethrowControlFlow(error);
    redirect(`${catalogue}?notice=${error instanceof ApiError && error.code === 'B2B_CONTACT_VERSION_CONFLICT' ? 'versionConflict' : 'error'}`);
  }
  revalidatePath(catalogue);
  redirect(`${catalogue}?notice=saved`);
}

export async function saveInquiryPreference(accepting: boolean) {
  if (typeof accepting !== 'boolean') return;
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  try {
    await apiFetch('/b2b/inquiries/preference', { businessId: business.id, method: 'PUT', body: JSON.stringify({ accepting }) });
  } catch (error) {
    rethrowControlFlow(error);
    redirect(`${inbox}?notice=error`);
  }
  revalidatePath(inbox);
  redirect(`${inbox}?notice=saved`);
}

export async function startCommercialInquiry(handle: string, listingId: string | null, form: FormData) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  let id: string;
  try {
    const created = await apiFetch<{ id: string }>('/b2b/inquiries', {
      businessId: business.id, method: 'POST', headers: { 'Idempotency-Key': value(form, 'key') },
      body: JSON.stringify({ handle, listingId, body: value(form, 'body') }),
    });
    id = created.id;
  } catch (error) {
    rethrowControlFlow(error);
    redirect(`${inbox}?notice=error`);
  }
  revalidatePath(inbox);
  redirect(`${inbox}/${id}`);
}

export async function updateInquiry(id: string, action: 'reply' | 'close' | 'block' | 'report', form: FormData) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  if (!['reply', 'close', 'block', 'report'].includes(action)) return;
  const p = `${inbox}/${encodeURIComponent(id)}`;
  const body = action === 'reply' ? { body: value(form, 'body') }
    : action === 'report' ? { reasonCode: value(form, 'reasonCode'), details: value(form, 'details') } : {};
  try {
    await apiFetch(`/b2b/inquiries/${encodeURIComponent(id)}/${action}`, { businessId: business.id, method: 'POST', body: JSON.stringify(body) });
  } catch (error) {
    rethrowControlFlow(error);
    redirect(`${p}?notice=error`);
  }
  revalidatePath(inbox);
  revalidatePath(p);
  redirect(`${action === 'block' ? inbox : p}?notice=saved`);
}

export async function markInquiryRead(id: string, messageIds: string[]) {
  const business = await getActiveBusiness();
  if (!business || !Array.isArray(messageIds) || messageIds.length > 100) return;
  try {
    await apiFetch(`/b2b/inquiries/${encodeURIComponent(id)}/read`, { businessId: business.id, method: 'POST', body: JSON.stringify({ messageIds }) });
    revalidatePath(inbox);
  } catch (error) {
    rethrowControlFlow(error);
  }
}
