import { TUTORIALS, stepRoute, type GuidanceAudience, type GuidanceWorkspace } from './registry';

/**
 * Sub-pages that inherit their parent destination's authorization in the existing navigation (each page still checks on the server).
 * Anything not listed here needs its own authorized destination: a tutorial never reveals a screen the menus would not show.
 */
const INHERITED: Readonly<Record<string, readonly string[]>> = {
  '/dashboard/community': ['/dashboard/community/posts', '/dashboard/community/notices'],
  '/dashboard/network': ['/dashboard/network/catalogue', '/dashboard/network/inquiries'],
};

export function expandAuthorized(hrefs: readonly string[]): Set<string> {
  const out = new Set(hrefs);
  for (const href of hrefs) for (const child of INHERITED[href] ?? []) out.add(child);
  return out;
}

/**
 * UGS-01A/F: tutorials the current user may be offered. Eligibility comes only from the destinations the existing permission-filtered navigation
 * already authorizes (the same registry the menus use), so a tutorial can never expose restricted or disabled functionality.
 * Presentation only: every page and API keeps its own server-side check.
 */
export function eligibleTutorialIds(workspace: GuidanceWorkspace, audience: GuidanceAudience | 'unavailable', authorizedHrefs: readonly string[]): string[] {
  if (audience === 'unavailable') return [];
  const authorized = expandAuthorized(authorizedHrefs);
  return TUTORIALS
    .filter((tutorial) => tutorial.workspace === workspace && tutorial.audience.includes(audience))
    .filter((tutorial) => tutorial.steps.every((_, index) => authorized.has(stepRoute(tutorial, index))))
    .map((tutorial) => tutorial.id);
}
