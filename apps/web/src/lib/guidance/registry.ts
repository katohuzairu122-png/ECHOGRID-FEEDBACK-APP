/**
 * UGS-01E/F: the tutorial registry. Isomorphic (no server-only imports) so the server can filter eligibility and the client can run a tour.
 *
 * A tutorial only explains existing screens: it highlights real elements by stable semantic identifiers (`data-guide`), never clicks or submits
 * anything, and never records operational progress. Copy lives under `loyalty.guidance.tutorials.<id>` (title, s1..sN).
 * Bump `GUIDANCE_VERSION` (or a tutorial's own `version`) when its steps change, so stored progress for the old steps is not reused.
 */
export const GUIDANCE_VERSION = 2;

export type GuidanceWorkspace = 'business' | 'customer';
export type GuidanceAudience = 'management' | 'cashier' | 'customer';

export interface TutorialStep {
  /** Stable semantic target (`data-guide` value). Absent: a centred explanation with no highlight. */
  target?: string;
  /** Route the step belongs to, when it differs from the tutorial's route (cross-page tutorial). */
  route?: string;
}

export interface TutorialDefinition {
  id: string;
  version: number;
  workspace: GuidanceWorkspace;
  audience: readonly GuidanceAudience[];
  /** Where the tutorial starts, and the authorized destination that makes it eligible. */
  route: string;
  /** Extra routes on which "Learn this page" offers it (exact paths). */
  alsoOn?: readonly string[];
  steps: readonly TutorialStep[];
}

const mgmt = ['management'] as const;
const staff = ['management', 'cashier'] as const;
const customer = ['customer'] as const;
const title = { target: 'page-title' } as const;
const content = { target: 'workspace-content' } as const;

export const TUTORIALS: readonly TutorialDefinition[] = [
  { id: 'loyaltyProgrammes', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/loyalty/programme', steps: [title, content] },
  { id: 'earningRules', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/loyalty/settings', steps: [title, content] },
  { id: 'rewards', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/loyalty/rewards', steps: [title, { target: 'rewards-new' }] },
  { id: 'tiers', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/loyalty/tiers', steps: [title, content] },
  { id: 'enrollment', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/branches', steps: [title, content] },
  {
    id: 'serve', version: 1, workspace: 'business', audience: staff, route: '/dashboard/loyalty/scan',
    steps: [{ target: 'serve-menu' }, { target: 'serve-menu' }, { target: 'serve-menu' }, { target: 'serve-menu' }, content],
  },
  { id: 'profile', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/profile', steps: [title, content] },
  { id: 'branches', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/branches', steps: [title, content] },
  { id: 'team', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/settings/team', steps: [title, content] },
  { id: 'community', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/community', steps: [title, { target: 'community-tabs' }] },
  { id: 'publishing', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/community/posts', steps: [title, content] },
  { id: 'notices', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/community/notices', steps: [title, content] },
  {
    id: 'network', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/network',
    steps: [title, { ...title, route: '/dashboard/network/catalogue' }, { ...title, route: '/dashboard/network/inquiries' }],
  },
  { id: 'messages', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/messages', steps: [title, content] },
  { id: 'feedback', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/feedback', steps: [title, content] },
  { id: 'surveys', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/surveys', steps: [title, content] },
  { id: 'analytics', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/analytics', steps: [title, content] },
  { id: 'billing', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/billing', steps: [title, content] },
  { id: 'settings', version: 1, workspace: 'business', audience: mgmt, route: '/dashboard/settings', steps: [title, content] },

  { id: 'myLoyalty', version: 1, workspace: 'customer', audience: customer, route: '/loyalty/dashboard/loyalties', steps: [title, { target: 'loyalty-wallet' }, { target: 'loyalty-wallet' }] },
  { id: 'join', version: 1, workspace: 'customer', audience: customer, route: '/loyalty/dashboard/loyalties', steps: [{ target: 'guidance-resume' }, content] },
  // CX-LOYALTY-UNIFIED-01: the QR now lives on My Loyalty; the tour keeps its id and stored progress.
  { id: 'card', version: 1, workspace: 'customer', audience: customer, route: '/loyalty/dashboard/loyalties', steps: [title, content] },
  { id: 'discover', version: 1, workspace: 'customer', audience: customer, route: '/loyalty/dashboard/discover', steps: [title, content] },
  { id: 'customerCommunity', version: 1, workspace: 'customer', audience: customer, route: '/loyalty/dashboard/community', steps: [title, content] },
  { id: 'customerMessages', version: 1, workspace: 'customer', audience: customer, route: '/loyalty/dashboard/messages', steps: [title, content] },
  { id: 'activity', version: 1, workspace: 'customer', audience: customer, route: '/loyalty/dashboard/notifications', steps: [title, content] },
  { id: 'privacy', version: 1, workspace: 'customer', audience: customer, route: '/loyalty/dashboard/settings', steps: [title, content] },
  { id: 'customerProfile', version: 1, workspace: 'customer', audience: customer, route: '/loyalty/dashboard/profile', steps: [title, content] },
];

export function tutorialById(id: string): TutorialDefinition | undefined {
  return TUTORIALS.find((tutorial) => tutorial.id === id);
}

/** Stored progress is only reused for the same steps. */
export function tutorialRevision(tutorial: TutorialDefinition): string {
  return `${GUIDANCE_VERSION}.${tutorial.version}`;
}

/** The route a step runs on. */
export function stepRoute(tutorial: TutorialDefinition, index: number): string {
  return tutorial.steps[index]?.route ?? tutorial.route;
}

/** The tutorial for exactly this page among the eligible ones ("Learn this page"); the first registered wins for shared routes. */
export function tutorialForPath(pathname: string, eligible: readonly string[]): TutorialDefinition | undefined {
  const path = pathname.replace(/\/+$/, '') || '/';
  const candidates = TUTORIALS.filter((tutorial) => eligible.includes(tutorial.id));
  return candidates.find((tutorial) => tutorial.route === path || tutorial.alsoOn?.includes(path))
    ?? candidates.find((tutorial) => tutorial.steps.some((step) => step.route === path));
}
