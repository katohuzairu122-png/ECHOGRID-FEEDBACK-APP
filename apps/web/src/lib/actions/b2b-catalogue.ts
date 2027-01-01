'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';

const root = '/dashboard/network/catalogue';
const review = '/platform/business-network/catalogue';
const text = (f: FormData, name: string) => String(f.get(name) ?? '').trim();
const nullable = (f: FormData, name: string) => text(f, name) || null;
type Save = 'settings' | 'new' | 'edit' | 'submit' | 'withdraw' | 'archive';

export async function saveCatalogueAction(action: Save, form: FormData): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const version = Number(text(form, 'version'));
  const id = encodeURIComponent(text(form, 'id'));
  const listing = {
    kind: text(form, 'kind'), name: text(form, 'name'), description: text(form, 'description'),
    unit: nullable(form, 'unit'), coverage: nullable(form, 'coverage'),
    availability: text(form, 'availability'), imageAssetId: nullable(form, 'imageAssetId'),
  };
  let path = '/b2b/catalogue/';
  let method = 'POST';
  let body: unknown;
  switch (action) {
    case 'settings':
      path += 'profile';
      method = 'PUT';
      body = { discoverable: form.has('discoverable'), classifications: form.getAll('classifications'), version };
      break;
    case 'new':
      path += 'listings';
      body = listing;
      break;
    case 'edit':
      path += `listings/${id}`;
      method = 'PUT';
      body = { ...listing, version };
      break;
    case 'submit':
    case 'withdraw':
    case 'archive':
      path += `listings/${id}/${action}`;
      body = { version };
      break;
    default: redirect(`${root}?notice=error`);
  }
  try {
    await apiFetch(path, { method, body: JSON.stringify(body), businessId: business.id });
  } catch (error) {
    rethrowControlFlow(error);
    const notice = error instanceof ApiError && error.code === 'B2B_PROFILE_REQUIRED' ? 'profileRequired'
      : error instanceof ApiError && error.code === 'B2B_CATALOGUE_VERSION_CONFLICT' ? 'versionConflict'
      : 'error';
    redirect(`${root}?notice=${notice}`);
  }
  revalidatePath('/dashboard/network', 'layout');
  revalidatePath(root);
  redirect(`${root}?notice=saved`);
}

export async function reviewCatalogueAction(form: FormData): Promise<void> {
  try {
    await apiFetch(`/platform/b2b/catalogue/${encodeURIComponent(text(form, 'id'))}/review`, {
      method: 'POST',
      body: JSON.stringify({
        version: Number(text(form, 'version')), decision: text(form, 'decision'), reason: text(form, 'reason'),
      }),
    });
  } catch (error) {
    rethrowControlFlow(error);
    redirect(`${review}?notice=error`);
  }
  revalidatePath(review);
  redirect(`${review}?notice=saved`);
}
