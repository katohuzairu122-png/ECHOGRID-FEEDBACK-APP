'use server';

import { revalidatePath } from 'next/cache';
import { getTranslations } from 'next-intl/server';
import { apiFetch } from '@/lib/api-client';
import { onboardingErrorKey } from '@/lib/onboarding-errors';
import { getActiveBusiness } from '@/lib/business';
import { readBranchForm } from '@/lib/branch-form';

export interface BranchFormState {
  error?: string;
  success?: boolean;
  /** Set by createBranchAction so the dialog can offer the next step (create a cashier for this branch). */
  createdBranchId?: string;
  createdBranchName?: string;
}

export async function createBranchAction(
  _prevState: BranchFormState,
  formData: FormData,
): Promise<BranchFormState> {
  const business = await getActiveBusiness();
  if (!business) return { error: 'No active business.' };

  let created: { id?: string; name?: string } | undefined;
  try {
    created = await apiFetch<{ id?: string; name?: string }>('/branches', {
      method: 'POST',
      businessId: business.id,
      body: JSON.stringify(readBranchForm(formData)),
    });
  } catch (err) {
    const t = await getTranslations('branches.form.errors');
    return { error: t(onboardingErrorKey(err)) };
  }

  // The client refreshes after receiving this success result. Calling
  // revalidatePath here can fail in the Cloudflare runtime after the branch
  // has already been created, which incorrectly sends the user to the error page.
  return {
    success: true,
    ...(created?.id ? { createdBranchId: created.id } : {}),
    ...(created?.name ? { createdBranchName: created.name } : {}),
  };
}

/**
 * Bound with `.bind(null, branchId)` at the call site (branch-form-dialog.tsx)
 * so useActionState still sees the (prevState, formData) shape it requires --
 * the standard pattern for passing an extra argument to a Server Action used
 * with that hook.
 */
export async function updateBranchAction(
  branchId: string,
  _prevState: BranchFormState,
  formData: FormData,
): Promise<BranchFormState> {
  const business = await getActiveBusiness();
  if (!business) return { error: 'No active business.' };

  try {
    await apiFetch(`/branches/${branchId}`, {
      method: 'PATCH',
      businessId: business.id,
      branchId,
      body: JSON.stringify(readBranchForm(formData)),
    });
  } catch (err) {
    const t = await getTranslations('branches.form.errors');
    return { error: t(onboardingErrorKey(err)) };
  }

  // The client refreshes after receiving this success result.
  return { success: true };
}

/**
 * Not wired through useActionState (see delete-branch-button.tsx) -- a
 * delete needs a confirm-then-fire interaction, not a form submission, so
 * it's called directly as a function inside startTransition instead.
 */
export async function deleteBranchAction(branchId: string): Promise<void> {
  const business = await getActiveBusiness();
  if (!business) return;

  await apiFetch(`/branches/${branchId}`, {
    method: 'DELETE',
    businessId: business.id,
    branchId,
  });

  revalidatePath('/dashboard/branches');
}

/** Only existing active/inactive states; no QR rotation, session write, or loyalty side effect is added here. */
export async function changeBranchStatusAction(branchId: string, status: 'active' | 'inactive'): Promise<boolean> {
  if (status !== 'active' && status !== 'inactive') return false;
  const business = await getActiveBusiness();
  if (!business) return false;

  try {
    await apiFetch(`/branches/${encodeURIComponent(branchId)}`, {
      method: 'PATCH',
      businessId: business.id,
      branchId,
      body: JSON.stringify({ status }),
    });
    return true;
  } catch {
    return false;
  }
}
