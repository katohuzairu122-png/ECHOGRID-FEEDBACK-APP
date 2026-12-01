/**
 * CX-20/22: one theme model for the whole web app (landing, customer, business, platform and cashier surfaces).
 * The choice is a NON-SENSITIVE device preference stored in a plain cookie (never an auth credential) so the server can
 * render the right theme on the first byte. `system` follows the device and is resolved by a tiny pre-paint script.
 */
export const THEME_COOKIE = 'tentaship-theme';
export const THEME_PREFERENCES = ['light', 'dark', 'system'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = 'light' | 'dark';

/** Dark is the established default presentation (authenticated workspaces and the landing page were dark-only). */
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'dark';

/** Browser/PWA chrome colours per resolved theme (the approved navy and the light canvas). */
export const THEME_CHROME_COLOR: Record<ResolvedTheme, string> = { dark: '#031824', light: '#f4f7fb' };

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function parseThemePreference(value: string | null | undefined): ThemePreference {
  return (THEME_PREFERENCES as readonly string[]).includes(value ?? '') ? (value as ThemePreference) : DEFAULT_THEME_PREFERENCE;
}

/** Server-side guess: `system` cannot be known before the browser runs, so it starts dark and the pre-paint script corrects it. */
export function initialResolvedTheme(preference: ThemePreference): ResolvedTheme {
  return preference === 'light' ? 'light' : 'dark';
}

export function resolveTheme(preference: ThemePreference, prefersLight: boolean): ResolvedTheme {
  return preference === 'system' ? (prefersLight ? 'light' : 'dark') : preference;
}

export function themeCookieString(preference: ThemePreference, secure: boolean): string {
  return `${THEME_COOKIE}=${preference}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/**
 * Runs before first paint (inline, from the root layout) so there is no flash of the wrong theme. It only reads the theme
 * cookie and the device preference and sets `data-theme` and the browser `color-scheme`; it never touches anything else.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark|system)/);var p=m?m[1]:'${DEFAULT_THEME_PREFERENCE}';var t=p==='system'?(window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):p;var e=document.documentElement;e.setAttribute('data-theme',t);e.style.colorScheme=t;}catch(_){}})();`;
