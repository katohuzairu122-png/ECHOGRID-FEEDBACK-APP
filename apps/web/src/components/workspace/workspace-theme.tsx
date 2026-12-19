'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { useTheme } from '@/components/theme/theme-provider';

/**
 * Workspace theme scope (UI Phase 1). DARK is the default authenticated presentation; LIGHT is a complete,
 * preserved token set (see app/globals.css) that nothing selects yet. The theme is carried as a data attribute on
 * the workspace root AND exposed through context, because portalled UI (dialogs) renders outside the root element
 * and must re-apply the same scope to receive the same tokens. Presentation only: no data, auth or routing here.
 */
export type WorkspaceTheme = 'dark' | 'light';
export const DEFAULT_WORKSPACE_THEME: WorkspaceTheme = 'dark';

const ThemeContext = createContext<WorkspaceTheme | undefined>(undefined);

/** The active workspace theme, or undefined outside an authenticated workspace (public pages stay light). */
export function useWorkspaceTheme(): WorkspaceTheme | undefined {
  return useContext(ThemeContext);
}

export function WorkspaceThemeRoot({
  theme: explicitTheme,
  className,
  density,
  wrapToolbar,
  children,
}: {
  theme?: WorkspaceTheme;
  className?: string | undefined;
  /** ADMIN-UX-01I: `compact` applies the information-dense administration scale (see workspace.module.css). Presentation only. */
  density?: 'compact' | undefined;
  wrapToolbar?: boolean | undefined;
  children: ReactNode;
}) {
  // CX-20: follow the app-wide Day/Night choice unless a theme is passed explicitly.
  const appTheme = useTheme().resolved;
  const theme = explicitTheme ?? appTheme ?? DEFAULT_WORKSPACE_THEME;
  return (
    <ThemeContext.Provider value={theme}>
      <div data-ws-root="" data-ws-theme={theme} {...(density ? { 'data-density': density } : {})} {...(wrapToolbar ? { 'data-wrap': '' } : {})} className={className}>
        {children}
      </div>
    </ThemeContext.Provider>
  );
}
