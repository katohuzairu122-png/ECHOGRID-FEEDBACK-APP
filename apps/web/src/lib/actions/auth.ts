'use server';

import { redirect } from 'next/navigation';
import { setSession, getRefreshTokenForLogout, clearSession } from '@/lib/session';
import { API_BASE_URL, apiFetch, ApiError } from '@/lib/api-client';
import { safeInternalPath } from '@/lib/safe-redirect';
import { refuseOnCashierHost } from '@/lib/cashier/host-guard';
import { clientAttributionHeaders } from '@/lib/cashier/client-attribution';

export interface AuthActionState {
  error?: string;
  /** Localized UI fallback when login cannot complete its API/session request. */
  errorKey?: 'unavailable';
  verificationSent?: boolean;
  email?: string;
  next?: string;
}

/**
 * State for the two password-recovery forms. Separate from AuthActionState
 * rather than adding optional fields to it: login/signup end in a redirect
 * and have no success state to represent, whereas both of these render one
 * in place. Overloading a single type would leave every consumer handling
 * fields that can never be set for their form.
 */
export interface PasswordResetActionState {
  error?: string;
  /** Set once the request has been accepted. Deliberately does NOT mean "an
   * email was sent" -- the API answers 202 whether or not the address
   * matched an account, and the UI must not imply otherwise. */
  submitted?: boolean;
  /** Set once a password has actually been changed. */
  success?: boolean;
  next?: string;
}

/**
 * Login/signup call the Hono API directly (not through apiFetch) -- there's
 * no access token yet at this point, so apiFetch's auth-header/refresh
 * machinery doesn't apply. Both convert the token-pair response into
 * httpOnly cookies via setSession(); the browser that submitted the form
 * never sees accessToken/refreshToken in any response body.
 */
async function callAuthEndpoint(
  path: 'login' | 'signup',
  body: Record<string, string>,
): Promise<AuthActionState> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await clientAttributionHeaders()) },
    body: JSON.stringify(body),
  });
  const result = (await response.json()) as {
    success?: boolean;
    data: { accessToken: string; refreshToken: string };
    error?: { message?: string };
  };

  if (!response.ok || !result.success) {
    return { error: result.error?.message ?? 'Something went wrong. Please try again.' };
  }

  await setSession(result.data);
  return {};
}

export async function loginAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  // SEC-CASHIER-R2b: never reaches the API from the cashier-only origin (404 before any API call).
  await refuseOnCashierHost();
  const email = String(formData.get('email') ?? '');
  const password = String(formData.get('password') ?? '');
  const requestedNext = String(formData.get('next') ?? '/dashboard');
  const next = safeInternalPath(requestedNext, '/dashboard');

  let result: AuthActionState;
  try {
    result = await callAuthEndpoint('login', { email, password });
  } catch {
    return { errorKey: 'unavailable' };
  }
  if (result.error) return result;

  redirect(next);
}

export async function signupAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  // SEC-CASHIER-R2b: never reaches the API from the cashier-only origin (404 before any API call).
  await refuseOnCashierHost();
  const email = String(formData.get('email') ?? '');
  const password = String(formData.get('password') ?? '');
  const fullName = String(formData.get('fullName') ?? '');
  const next = safeInternalPath(String(formData.get('next') ?? '/dashboard'), '/dashboard');
  const acceptTerms = formData.get('acceptTerms') === 'on';
  // Server Actions are public HTTP endpoints, so the browser's required
  // checkbox is reinforced here before an account can be created.
  if (!acceptTerms) {
    return { error: 'You must accept the Terms of Service and Privacy Policy.' };
  }

  const response = await fetch(`${API_BASE_URL}/api/v1/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await clientAttributionHeaders()) },
    body: JSON.stringify({ email, password, fullName, next }),
  });
  const result = (await response.json().catch(() => null)) as { success?: boolean; error?: { message?: string } } | null;
  if (!response.ok || !result?.success) return { error: result?.error?.message ?? 'Something went wrong. Please try again.' };
  return { verificationSent: true, email, next };
}

/**
 * POSTs to an auth endpoint that answers with an empty body (202/204) and
 * returns only an error message, if any.
 *
 * Separate from callAuthEndpoint above because that one always parses JSON
 * and expects a token pair -- neither is true here. The recovery endpoints
 * deliberately return no body at all: the request endpoint has nothing it
 * can safely say (see below), and the confirm endpoint revokes every
 * session rather than issuing one.
 */
async function callEmptyBodyAuthEndpoint(
  path: string,
  body: Record<string, string>,
): Promise<{ error?: string; code?: string; status?: number }> {
  // H3-1: the recovery calls carry the signed real client too, so the API throttles per source instead of per web Worker.
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await clientAttributionHeaders()) },
    body: JSON.stringify(body),
  });

  if (response.ok) return {};

  // Only read a body on failure -- a success has none, and calling .json()
  // on an empty 204 throws.
  const result = (await response.json().catch(() => null)) as {
    error?: { message?: string; code?: string };
  } | null;

  return {
    status: response.status,
    ...(result?.error?.code ? { code: result.error.code } : {}),
    error: result?.error?.message ?? 'Something went wrong. Please try again.',
  };
}

export type ResendVerificationActionState = {
  errorCode?: 'rateLimited' | 'unavailable';
  verificationSent?: boolean;
};

export async function requestEmailVerificationAction(
  _prevState: ResendVerificationActionState,
  formData: FormData,
): Promise<ResendVerificationActionState> {
  await refuseOnCashierHost();
  const email = String(formData.get('email') ?? '');
  const next = safeInternalPath(String(formData.get('next') ?? '/dashboard'), '/dashboard');
  try {
    const result = await callEmptyBodyAuthEndpoint('email-verification/request', { email, next });
    if (!result.error) return { verificationSent: true };
    if (result.status === 429) return { errorCode: 'rateLimited' };
  } catch {
    // Keep provider and transport details out of customer-facing copy.
  }
  return { errorCode: 'unavailable' };
}

export type VerifyEmailActionState = {
  errorCode?: 'invalid' | 'rateLimited' | 'unavailable';
  success?: boolean;
  next?: string;
};

export async function verifyEmailAction(
  _prevState: VerifyEmailActionState,
  formData: FormData,
): Promise<VerifyEmailActionState> {
  await refuseOnCashierHost();
  const token = String(formData.get('token') ?? '');
  const next = safeInternalPath(String(formData.get('next') ?? '/dashboard'), '/dashboard');
  try {
    const result = await callEmptyBodyAuthEndpoint('email-verification/confirm', { token });
    if (!result.error) return { success: true, next };
    if (result.status === 429) return { errorCode: 'rateLimited', next };
    if (result.code === 'INVALID_RESET_TOKEN' || result.status === 400) return { errorCode: 'invalid', next };
  } catch {
    // Network failures use the same retry message as other unknown failures.
  }
  return { errorCode: 'unavailable', next };
}

/**
 * Step 1 of recovery. Returns `submitted: true` for any accepted request,
 * and the UI shows an identical confirmation either way.
 *
 * This is the browser-side half of the API's account-enumeration defence
 * (see POST /auth/password-reset/request). The API is careful to answer 202
 * for unknown addresses; surfacing a "no such account" message here would
 * hand back exactly the oracle it withholds. The only thing that can
 * legitimately fail here is the request never reaching the API at all --
 * a rate-limit rejection or a network error -- which is what `error`
 * carries.
 */
export async function requestPasswordResetAction(
  _prevState: PasswordResetActionState,
  formData: FormData,
): Promise<PasswordResetActionState> {
  // SEC-CASHIER-R2b: never reaches the API from the cashier-only origin (404 before any API call).
  await refuseOnCashierHost();
  const email = String(formData.get('email') ?? '');

  const result = await callEmptyBodyAuthEndpoint('password-reset/request', {
    email,
  });

  if (result.error) return { error: result.error };

  return { submitted: true };
}

/**
 * Step 2 of recovery. Returns `success: true` rather than redirecting to
 * /login: the reset revokes every session, so the user lands on the login
 * page logged out either way -- and an unexplained bounce back to a login
 * form reads as a failure. An explicit confirmation, then a deliberate
 * click through to log in, is the difference between "it worked" and "did
 * that work?".
 */
export async function resetPasswordAction(
  _prevState: PasswordResetActionState,
  formData: FormData,
): Promise<PasswordResetActionState> {
  // SEC-CASHIER-R2b: never reaches the API from the cashier-only origin (404 before any API call).
  await refuseOnCashierHost();
  const token = String(formData.get('token') ?? '');
  const newPassword = String(formData.get('newPassword') ?? '');
  const confirmPassword = String(formData.get('confirmPassword') ?? '');

  // Checked here as well as in the browser: the client-side comparison is a
  // convenience, and a Server Action is a public HTTP endpoint that can be
  // called without ever rendering the form. Mismatch is caught before the
  // API call so a typo doesn't burn the single-use token.
  if (newPassword !== confirmPassword) {
    return { error: 'Passwords do not match.' };
  }

  const result = await callEmptyBodyAuthEndpoint('password-reset/confirm', {
    token,
    newPassword,
  });

  if (result.error) return { error: result.error };

  return { success: true };
}

/**
 * Changes the password for the currently authenticated user.
 *
 * Unlike password recovery, this endpoint requires the current authenticated
 * session, so it must go through apiFetch() rather than the unauthenticated
 * callEmptyBodyAuthEndpoint() helper. apiFetch() attaches the access token
 * and performs the repository's normal refresh/retry handling.
 *
 * A successful password change revokes every refresh session in the API.
 * Once the API confirms success, the local cookies are therefore cleared as
 * well and the user is sent back to login. Failed password-change attempts
 * deliberately leave the current session untouched.
 */
export interface ProfileActionState {
  error?: string;
  success?: boolean;
}

export async function updateProfileAction(
  _prevState: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const fullName = String(formData.get('fullName') ?? '').trim();
  const phone = String(formData.get('phone') ?? '').trim();

  try {
    await apiFetch('/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({ fullName, phone: phone || null }),
    });
    return { success: true };
  } catch (err) {
    return {
      error: err instanceof ApiError ? err.message : 'Something went wrong. Please try again.',
    };
  }
}

export interface ChangePasswordActionState {
  error?: string;
}

export async function changePasswordAction(
  _prevState: ChangePasswordActionState,
  formData: FormData,
): Promise<ChangePasswordActionState> {
  const currentPassword = String(formData.get('currentPassword') ?? '');
  const newPassword = String(formData.get('newPassword') ?? '');
  const confirmPassword = String(formData.get('confirmPassword') ?? '');

  // Server-side validation is required even though the eventual form also
  // performs this check in the browser: Server Actions can be invoked
  // without rendering the client component first.
  if (newPassword !== confirmPassword) {
    return { error: 'Passwords do not match.' };
  }

  try {
    await apiFetch<void>('/auth/password/change', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword,
        newPassword,
      }),
    });
  } catch (err) {
    if (err instanceof ApiError) {
      return { error: err.message };
    }

    return {
      error: 'Something went wrong. Please try again.',
    };
  }

  // The API has now changed the password and revoked every refresh session.
  // Clear the corresponding local cookies so the browser cannot retain a
  // stale session that can no longer be refreshed.
  await clearSession();
  redirect('/login');
}

/**
 * Revokes the server-side refresh token before clearing its local cookie.
 * Reporting success after a network or API failure would leave a usable
 * 30-day credential behind while telling the user they had signed out. Keep
 * the cookie on failure so the same logout action can safely be retried.
 */
export async function logoutAction(): Promise<void> {
  await refuseOnCashierHost();
  const refreshToken = await getRefreshTokenForLogout();

  if (refreshToken) {
    let response: Response;
    try {
      response = await fetch(`${API_BASE_URL}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
    } catch {
      throw new Error('Unable to sign out safely. Please try again.');
    }

    if (!response.ok) {
      throw new Error('Unable to sign out safely. Please try again.');
    }
  }

  await clearSession();
  redirect('/');
}
