import 'server-only';
import { ApiError, apiFetch } from './api-client';
import { customerApiFetch } from './customer-api-client';
import {
  parseDiscoveryAnalytics, parseDiscoveryCategories, parseDiscoveryItems, parseDiscoveryParticipation, parseDiscoveryPreferences,
  type DiscoveryAnalytics, type DiscoveryCategory, type DiscoveryCustomerMode, type DiscoveryItem, type DiscoveryParticipation, type DiscoveryPreferences,
} from './discovery-view';

export * from './discovery-view';
const PAGE = '/loyalty/dashboard/discover';

export type CustomerDiscovery =
  | { state: 'unavailable' }
  | { state: 'ready'; items: DiscoveryItem[]; preferences: DiscoveryPreferences; categories: DiscoveryCategory[] };

/** The control answers a generic 404 while disabled: that is shown as "not available yet", never as an error. A transient failure is rethrown for the page to report. */
export async function getCustomerDiscovery(mode: DiscoveryCustomerMode, locale: string): Promise<CustomerDiscovery> {
  const q = `locale=${encodeURIComponent(locale)}`;
  try {
    const [feed, preferences, categories] = await Promise.all([
      customerApiFetch<unknown>(`/customer-discovery/feed?mode=${mode}&${q}`, { cache: 'no-store' }, PAGE),
      customerApiFetch<unknown>('/customer-discovery/preferences', { cache: 'no-store' }, PAGE),
      customerApiFetch<unknown>(`/customer-discovery/categories?${q}`, { cache: 'no-store' }, PAGE),
    ]);
    return { state: 'ready', items: parseDiscoveryItems(feed), preferences: parseDiscoveryPreferences(preferences), categories: parseDiscoveryCategories(categories) };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return { state: 'unavailable' };
    throw error;
  }
}

export type BusinessDiscovery =
  | { state: 'unavailable' | 'forbidden' }
  | { state: 'ready'; participation: DiscoveryParticipation; b2b: DiscoveryItem[] };

export async function getBusinessDiscovery(businessId: string, locale: string): Promise<BusinessDiscovery> {
  try {
    const participation = parseDiscoveryParticipation(await apiFetch<unknown>('/business-discovery/participation', { businessId, cache: 'no-store' }));
    let b2b: DiscoveryItem[] = [];
    if (participation.status === 'participating') {
      try { b2b = parseDiscoveryItems(await apiFetch<unknown>(`/business-discovery/b2b?locale=${encodeURIComponent(locale)}`, { businessId, cache: 'no-store' })); }
      catch (error) { if (!(error instanceof ApiError && error.status === 403)) throw error; }
    }
    return { state: 'ready', participation, b2b };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return { state: 'unavailable' };
    if (error instanceof ApiError && error.status === 403) return { state: 'forbidden' };
    throw error;
  }
}

export type BusinessDiscoveryAnalytics = { state: 'ready'; analytics: DiscoveryAnalytics; advancedLocked: boolean } | { state: 'unavailable' };

/** Basic figures are always loaded; the advanced view is requested too and a 403 ENTITLEMENT_REQUIRED simply means it is locked for this plan. */
export async function getBusinessDiscoveryAnalytics(businessId: string, range: 7 | 30 | 90): Promise<BusinessDiscoveryAnalytics> {
  try {
    const basic = await apiFetch<unknown>(`/business-discovery/analytics?range=${range}`, { businessId, cache: 'no-store' });
    let advanced: unknown = null;
    let advancedLocked = false;
    try { advanced = await apiFetch<unknown>(`/business-discovery/analytics/advanced?range=${range}`, { businessId, cache: 'no-store' }); }
    catch (error) { if (error instanceof ApiError && error.status === 403) advancedLocked = true; else throw error; }
    return { state: 'ready', analytics: parseDiscoveryAnalytics(basic, advanced), advancedLocked };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return { state: 'unavailable' };
    throw error;
  }
}
