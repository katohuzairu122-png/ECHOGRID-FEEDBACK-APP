import 'server-only';
import { getAccessToken } from './session';
import { getCashierAccessToken } from './cashier/session';
import { isCashierSurface } from './cashier/surface';
import { onCashierHost } from './cashier/host-guard';
import { signedAttributionHeadersSafe } from './cashier/client-attribution';
import { ApiError } from './api-error';

// Re-exported so the many server-side callers that `import { ApiError } from
// '@/lib/api-client'` keep working; the class itself now lives in the
// server-only-free api-error.ts so Client Components can import it too.
export { ApiError };

export const API_BASE_URL = process.env.API_BASE_URL ?? 'http://localhost:8787';

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details?: unknown };
}

/**
 * The one place authenticated server-side code calls the Hono API from.
 * Session rotation happens in middleware.ts, where Next.js permits response
 * cookies to be written. Server Components may read cookies but must never
 * refresh or clear them during render.
 */
export async function apiFetch<T>(
  path: string,
  options: RequestInit & { businessId?: string; branchId?: string } = {},
): Promise<T> {
  return parseEnvelope<T>(await apiFetchResponse(path, options));
}

/** Authenticated raw response for closed, server-owned binary routes. */
export async function apiFetchResponse(
  path: string,
  options: RequestInit & { businessId?: string; branchId?: string } = {},
): Promise<Response> {
  const { businessId, branchId, ...init } = options;
  // SEC-CASHIER-R2 F4: the staff API is not reachable from the cashier-only origin; only a cashier action may call out there.
  if (!isCashierSurface() && (await onCashierHost())) {
    throw new ApiError('Not available on this origin.', 404, 'WRONG_ORIGIN');
  }
  // CASHIER-PWA-01 C4: inside a cashier action the cashier token is sent; everywhere else the staff token, unchanged.
  const accessToken = isCashierSurface() ? await getCashierAccessToken() : await getAccessToken();
  // SEC-CASHIER-POST-R2 C1 / H2: every call carries the signed real client (when the secret is configured), so the API's audit rows
  // and its global per-source floor name the person's device, not this Worker's shared egress address.
  const attribution = await signedAttributionHeadersSafe();
  return callApi(path, init, accessToken, businessId, branchId, attribution);
}

async function callApi(
  path: string,
  init: RequestInit,
  accessToken: string | undefined,
  businessId?: string,
  branchId?: string,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (businessId) headers.set('X-Business-Id', businessId);
  if (branchId) headers.set('X-Branch-Id', branchId);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  return fetch(`${API_BASE_URL}/api/v1${path}`, { ...init, headers });
}

/**
 * Exported so lib/public-api-client.ts can reuse the same API envelope
 * handling for anonymous QR and feedback routes.
 */
export async function parseEnvelope<T>(response: Response): Promise<T> {
  if (response.status === 204) {
    return undefined as T;
  }

  const body = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!response.ok || !body?.success) {
    throw new ApiError(
      body?.error?.message ?? 'Request failed.',
      response.status,
      body?.error?.code,
      body?.error?.details,
    );
  }
  return body.data as T;
}
