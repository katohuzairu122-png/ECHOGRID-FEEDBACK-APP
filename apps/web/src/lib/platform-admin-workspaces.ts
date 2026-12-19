import { DEPARTMENT_IDS, DEPARTMENTS, workspacesFor, type ConsoleControls, type PlatformRole, type PlatformWorkspace } from './platform-console';

/**
 * ADMIN-UX-01C: the eight operational categories of the unified administration dashboard. This is a presentation grouping of the EXISTING workspace registry
 * (`DEPARTMENTS`); it adds no route, grants no access and never widens a role: membership is computed through `workspacesFor`, so a workspace is listed only
 * where the registry already lists it for that role and deployment controls. Every registered workspace belongs to exactly one category (guarded by a test), so
 * consolidating the dashboard cannot lose a feature.
 */
export const ADMIN_CATEGORY_IDS = ['business', 'customers', 'moderation', 'billing', 'network', 'publishing', 'legal', 'operations'] as const;
export type AdminCategoryId = (typeof ADMIN_CATEGORY_IDS)[number];

export const ADMIN_CATEGORIES: Record<AdminCategoryId, readonly string[]> = {
  business: ['/platform/businesses', '/platform/business-verifications'],
  customers: ['/platform/customers'],
  moderation: ['/platform/customers/reports', '/platform/customers/appeals', '/platform/network-moderation', '/platform/enforcement', '/platform/support'],
  billing: ['/platform/billing', '/platform/commercial'],
  network: ['/platform/business-network', '/platform/tentaship', '/platform/loyalty'],
  publishing: ['/platform/publishing', '/platform/communications'],
  legal: ['/platform/legal', '/platform/translation'],
  operations: ['/platform/audit-log', '/platform/access', '/platform/staff', '/platform/operations', '/platform/configuration', '/platform/quality'],
};

/** Every workspace href in the registry except the overview itself. */
export function allRegisteredHrefs(): string[] {
  return DEPARTMENT_IDS.flatMap((id) => DEPARTMENTS[id].map((w) => w.href)).filter((href) => href !== '/platform');
}

export interface AdminCategoryView { id: AdminCategoryId; workspaces: PlatformWorkspace[] }

/** The categories a role may see right now, each with only the workspaces the registry already allows for that role and controls. Empty categories are omitted. */
export function adminCategoriesFor(role: PlatformRole, controls: ConsoleControls = {}): AdminCategoryView[] {
  const allowed = new Map<string, PlatformWorkspace>();
  for (const id of DEPARTMENT_IDS) for (const w of workspacesFor(id, role, controls)) allowed.set(w.href, w);
  return ADMIN_CATEGORY_IDS.flatMap((id) => {
    const workspaces = ADMIN_CATEGORIES[id].flatMap((href) => { const w = allowed.get(href); return w ? [w] : []; });
    return workspaces.length ? [{ id, workspaces }] : [];
  });
}

/** The category that owns a pathname (longest matching workspace href wins), or null. */
export function adminCategoryOf(pathname: string): AdminCategoryId | null {
  let best: { id: AdminCategoryId; length: number } | null = null;
  for (const id of ADMIN_CATEGORY_IDS) {
    for (const href of ADMIN_CATEGORIES[id]) {
      if ((pathname === href || pathname.startsWith(`${href}/`)) && (!best || href.length > best.length)) best = { id, length: href.length };
    }
  }
  return best?.id ?? null;
}
