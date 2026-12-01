'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  THEME_CHROME_COLOR,
  initialResolvedTheme,
  resolveTheme,
  themeCookieString,
  type ResolvedTheme,
  type ThemePreference,
} from '@/lib/theme';

interface ThemeContextValue {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (next: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

/** Writes the resolved theme to the document and the browser/PWA chrome colour. Presentation only. */
function applyToDocument(resolved: ResolvedTheme): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved);
  root.style.colorScheme = resolved;
  const colour = THEME_CHROME_COLOR[resolved];
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (metas.length === 0) {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = colour;
    document.head.appendChild(meta);
  } else {
    metas.forEach((meta) => {
      meta.setAttribute('content', colour);
      meta.removeAttribute('media');
    });
  }
}

export function ThemeProvider({ initialPreference, children }: { initialPreference: ThemePreference; children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(initialPreference);
  const [resolved, setResolved] = useState<ResolvedTheme>(initialResolvedTheme(initialPreference));

  // Follow the device while the preference is `system` (and settle the server's dark guess after hydration).
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: light)');
    const sync = () => {
      const next = resolveTheme(preference, query.matches);
      setResolved(next);
      applyToDocument(next);
    };
    sync();
    if (preference !== 'system') return undefined;
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, [preference]);

  const setPreference = useCallback((next: ThemePreference) => {
    try {
      document.cookie = themeCookieString(next, window.location.protocol === 'https:');
    } catch {
      // Cookies blocked: the theme still changes for this page view.
    }
    setPreferenceState(next);
  }, []);

  const value = useMemo(() => ({ preference, resolved, setPreference }), [preference, resolved, setPreference]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** The active theme controls. Outside a provider (isolated tests, error boundaries) it degrades to dark with a no-op setter. */
export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext) ?? { preference: 'dark', resolved: 'dark', setPreference: () => undefined };
}
