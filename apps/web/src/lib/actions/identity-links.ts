'use server';

import { revalidatePath } from 'next/cache';
import type { LinkedAccountDto } from '@echo-grid-feedback/shared-types';
import { ApiError, apiFetch } from '@/lib/api-client';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { attemptBusinessSignIn, attemptCustomerEmailSignIn } from '@/lib/auth/sign-in-attempts';
import { BUSINESS_HOME, CUSTOMER_HOME } from '@/lib/auth/post-sign-in-route';

/**
 * CX-27/30: link, unlink and switch between a person's customer and business accounts. Every proof is a password re-entered
 * in the form; nothing here reads a password from storage. A switch signs in to the OTHER account with that account's own
 * password, using the login email from the server's link record (never an email typed into the request), so it cannot be
 * used to sign in to arbitrary accounts. The two sessions stay separate; no privilege moves between them.
 */
export type LinkActionState = {
  done?: true;
  next?: string;
  error?: 'invalid' | 'conflict' | 'rate_limited' | 'unavailable' | 'not_linked';
};

const text = (formData: FormData, key: string) => String(formData.get(key) ?? '');

function failure(error: unknown): LinkActionState {
  rethrowControlFlow(error);
  if (error instanceof ApiError) {
    if (error.status === 429) return { error: 'rate_limited' };
    if (error.status === 409) return { error: 'conflict' };
    if (error.status === 400 || error.status === 404) return { error: 'invalid' };
  }
  return { error: 'unavailable' };
}

const post = (body: object) => ({ method: 'POST', body: JSON.stringify(body) });

/** Customer signed in: link the business account whose email and password were just entered. */
export async function linkBusinessAccountAction(
  _prev: LinkActionState,
  formData: FormData,
): Promise<LinkActionState> {
  try {
    await customerApiFetch(
      '/customer-identity-links',
      post({
        businessEmail: text(formData, 'email'),
        businessPassword: text(formData, 'password'),
      }),
    );
  } catch (error) {
    return failure(error);
  }
  revalidatePath('/loyalty/dashboard/profile');
  return { done: true };
}

/** Business user signed in: link the customer account whose email and password were just entered. */
export async function linkCustomerAccountAction(
  _prev: LinkActionState,
  formData: FormData,
): Promise<LinkActionState> {
  try {
    await apiFetch(
      '/identity-links',
      post({
        customerEmail: text(formData, 'email'),
        customerPassword: text(formData, 'password'),
      }),
    );
  } catch (error) {
    return failure(error);
  }
  revalidatePath('/dashboard/settings');
  return { done: true };
}

export async function unlinkFromCustomerAction(
  _prev: LinkActionState,
  formData: FormData,
): Promise<LinkActionState> {
  try {
    await customerApiFetch(
      '/customer-identity-links/unlink',
      post({ currentPassword: text(formData, 'password') }),
    );
  } catch (error) {
    return failure(error);
  }
  revalidatePath('/loyalty/dashboard/profile');
  return { done: true };
}

export async function unlinkFromBusinessAction(
  _prev: LinkActionState,
  formData: FormData,
): Promise<LinkActionState> {
  try {
    await apiFetch('/identity-links/unlink', post({ currentPassword: text(formData, 'password') }));
  } catch (error) {
    return failure(error);
  }
  revalidatePath('/dashboard/settings');
  return { done: true };
}

/** Switch to the linked account on the other side by entering THAT account's password. Hidden field `target` is business|customer. */
export async function switchAccountAction(
  _prev: LinkActionState,
  formData: FormData,
): Promise<LinkActionState> {
  const target = text(formData, 'target') === 'customer' ? 'customer' : 'business';
  const password = text(formData, 'password');
  if (password.length === 0) return { error: 'invalid' };
  let otherEmail: string | null;
  try {
    // The CURRENT side is the opposite of the target; its own session is what authorises reading its link.
    const status =
      target === 'business'
        ? await customerApiFetch<LinkedAccountDto>('/customer-identity-links')
        : await apiFetch<LinkedAccountDto>('/identity-links');
    otherEmail = status.linked ? status.otherLoginEmail : null;
  } catch (error) {
    return failure(error);
  }
  if (!otherEmail) return { error: 'not_linked' };
  const result =
    target === 'business'
      ? await attemptBusinessSignIn(otherEmail, password)
      : await attemptCustomerEmailSignIn(otherEmail, password);
  if (result === 'ok')
    return { done: true, next: target === 'business' ? BUSINESS_HOME : CUSTOMER_HOME };
  return {
    error:
      result === 'rate_limited'
        ? 'rate_limited'
        : result === 'unavailable'
          ? 'unavailable'
          : 'invalid',
  };
}
