/**
 * NOT APPLIED BY THE ROOT LAYOUT (26 Dec 2026). The root layout is not re-rendered by client-side navigation (nor is a root template), so choosing the browser's
 * message set there by path went stale: landing page -> sign-in showed raw translation keys until a reload. The layout now sends the full catalogue. These
 * helpers are kept (with their tests) for a future per-segment provider design.
 *
 * PERF-01: which translation namespaces the browser needs on the public entry pages.
 *
 * The root layout used to send EVERY namespace (about 350 KB of JSON, roughly 490 KB inside the HTML)
 * to the browser on every request, including the signed-out landing and sign-in pages. These pages
 * only render client components from the namespaces below (plus the globally mounted notice,
 * report-issue, language and theme controls, all under `common`). Server components are unaffected:
 * they read translations through the request config, not this provider.
 *
 * Any path not listed here keeps the full catalogue (the safe default), so adding a client component
 * elsewhere can never break because of this file. If a listed page starts using another namespace,
 * add it here; the test fails when a listed page's client components reference one that is missing.
 */
export const PATH_HEADER = 'x-ff-path';

const ENTRY_NAMESPACES = ['common', 'auth', 'landing', 'legal'] as const;
const ENTRY_PATHS: ReadonlySet<string> = new Set(['/', '/login', '/signup', '/forgot-password', '/reset-password']);

// The sign-up form's step controls reuse the existing `dashboard.surveys.builder` Next / Back / Steps / Identity strings (no new copy, no locale release). Only /signup needs the extra namespace; move those four strings into `auth` at the next governed locale release and drop this.
const SIGNUP_NAMESPACES = [...ENTRY_NAMESPACES, 'dashboard'] as const;

export function clientNamespacesForPath(pathname: string | null | undefined): readonly string[] | null {
  if (!pathname) return null;
  if (pathname === '/signup') return SIGNUP_NAMESPACES;
  return ENTRY_PATHS.has(pathname) ? ENTRY_NAMESPACES : null;
}

export function pickMessages<T extends Record<string, unknown>>(messages: T, namespaces: readonly string[] | null): Partial<T> | T {
  if (!namespaces) return messages;
  return Object.fromEntries(Object.entries(messages).filter(([key]) => namespaces.includes(key))) as Partial<T>;
}
