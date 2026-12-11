import 'server-only';
import { ApiError, apiFetch } from './api-client';
import { parseBusinessNotices, type BusinessNotices } from './business-notices-view';

export * from './business-notices-view';

export async function getBusinessNotices(businessId: string): Promise<BusinessNotices> {
  try {
    return parseBusinessNotices(await apiFetch<unknown>('/network/business-posts/notices', { businessId }));
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { state: 'forbidden' };
    if (error instanceof ApiError && error.status === 404) return { state: 'closed' };
    return { state: 'unavailable' };
  }
}
