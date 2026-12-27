/**
 * GUIDED-UX-01B: the feature-local menu registry. It lists only DESTINATIONS INSIDE one existing feature, with the label keys that feature's own
 * section navigation already uses (no new strings). It never grants access: the menu is shown only when the feature's root is in the caller's
 * permission-filtered navigation, and every destination keeps its own server-side check.
 */
export type FeatureMenuLabelSource = 'surveysNav' | 'surveyFormatsNav';
export interface FeatureMenuEntry { href: string; source: FeatureMenuLabelSource; key: string }
export interface FeatureMenuDef { id: string; root: string; entries: readonly FeatureMenuEntry[] }

export const FEATURE_MENUS: readonly FeatureMenuDef[] = [
  {
    id: 'surveys',
    root: '/dashboard/surveys',
    entries: [
      { href: '/dashboard/surveys', source: 'surveysNav', key: 'overview' },
      { href: '/dashboard/surveys/new', source: 'surveyFormatsNav', key: 'create' },
      { href: '/dashboard/surveys/templates', source: 'surveysNav', key: 'templates' },
      { href: '/dashboard/surveys/my', source: 'surveysNav', key: 'mySurveys' },
      { href: '/dashboard/surveys/distribution', source: 'surveysNav', key: 'distribution' },
      { href: '/dashboard/surveys/analytics', source: 'surveyFormatsNav', key: 'insights' },
      { href: '/dashboard/surveys/responses', source: 'surveysNav', key: 'responses' },
    ],
  },
];

const within = (pathname: string, root: string) => pathname === root || pathname.startsWith(`${root}/`);

/** The menu for the current path, or null when the path is outside every feature or the feature root is not authorized. */
export function featureMenuFor(pathname: string, authorizedHrefs: readonly string[]): FeatureMenuDef | null {
  const def = FEATURE_MENUS.find((m) => within(pathname, m.root));
  if (!def || !authorizedHrefs.includes(def.root)) return null;
  return def;
}
