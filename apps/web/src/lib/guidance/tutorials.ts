/**
 * UGS-01E/F: the role-specific tutorial registry. A tutorial lists only features the current role may use (each step can require a permission);
 * a step whose real UI target is not on screen degrades to a centred card, and no tutorial ever performs an action.
 */
export type TutorialAudience = 'management' | 'cashier' | 'customer';

export interface TutorialStep {
  id: string;
  /** Stable semantic target: `nav:<href>` for a navigation entry, otherwise the value of a `data-tutorial-target` attribute. */
  target: string;
  /** The page the step belongs to; when the user is elsewhere the card offers a link there (cross-page tutorials). */
  route?: string;
  requires?: string;
}

export interface Tutorial {
  id: string;
  /** Bump to re-offer a changed tutorial; stored progress for an older version is ignored. */
  version: number;
  audience: TutorialAudience;
  requires?: string;
  startRoute: string;
  steps: TutorialStep[];
}

export const TUTORIALS: readonly Tutorial[] = [
  {
    id: 'business-loyalty-tour', version: 1, audience: 'management', requires: 'loyalty:accounts:view', startRoute: '/dashboard/loyalty',
    steps: [
      { id: 'loyalty', target: 'nav:/dashboard/loyalty', route: '/dashboard/loyalty' },
      { id: 'serve', target: 'nav:/dashboard/loyalty/scan', requires: 'loyalty:serve' },
      { id: 'sections', target: 'loyalty-subnav', route: '/dashboard/loyalty' },
      { id: 'messages', target: 'nav:/dashboard/messages', requires: 'messages:view' },
      { id: 'analytics', target: 'nav:/dashboard/analytics', requires: 'analytics:view' },
    ],
  },
  {
    id: 'business-programme', version: 1, audience: 'management', requires: 'rewards:manage', startRoute: '/dashboard/loyalty/programme',
    steps: [
      { id: 'choose', target: 'programme-choose', route: '/dashboard/loyalty/programme' },
      { id: 'rewards', target: 'loyalty-subnav', route: '/dashboard/loyalty/programme' },
    ],
  },
  {
    id: 'cashier-serve', version: 1, audience: 'cashier', requires: 'loyalty:serve', startRoute: '/dashboard/loyalty/scan',
    steps: [
      { id: 'serve', target: 'nav:/dashboard/loyalty/scan', route: '/dashboard/loyalty/scan' },
      { id: 'confirm', target: 'serve-main', route: '/dashboard/loyalty/scan' },
    ],
  },
  {
    id: 'customer-loyalty', version: 1, audience: 'customer', startRoute: '/loyalty/dashboard/loyalties',
    steps: [
      { id: 'wallet', target: 'nav:/loyalty/dashboard/loyalties', route: '/loyalty/dashboard/loyalties' },
      { id: 'discover', target: 'nav:/loyalty/dashboard/discover' },
      { id: 'community', target: 'nav:/loyalty/dashboard/community' },
      { id: 'profile', target: 'nav:/loyalty/dashboard/profile' },
    ],
  },
];

export interface GuidanceViewer {
  audience: TutorialAudience;
  permissions: readonly string[];
}

export const tutorialSteps = (tutorial: Tutorial, viewer: GuidanceViewer): TutorialStep[] =>
  tutorial.steps.filter((step) => !step.requires || viewer.permissions.includes(step.requires));

/** Only tutorials for the viewer's audience whose permission is held and that keep at least one step. */
export function tutorialsFor(viewer: GuidanceViewer): Tutorial[] {
  return TUTORIALS.filter(
    (t) => t.audience === viewer.audience && (!t.requires || viewer.permissions.includes(t.requires)) && tutorialSteps(t, viewer).length > 0,
  );
}

export const findTutorial = (id: string): Tutorial | undefined => TUTORIALS.find((t) => t.id === id);
