import type { ReactNode } from 'react';
import { AppFooter } from '@/components/brand';
import styles from './workspace.module.css';
import { WorkspaceThemeRoot, type WorkspaceTheme } from './workspace-theme';
import { ThemeToggle } from '@/components/theme/theme-toggle';

/** Presentation-only boundary. Authorization remains in each existing layout/API. */
export function WorkspaceShell({
  navigation,
  context,
  children,
  skipLabel,
  footer = <AppFooter />,
  theme,
}: {
  navigation: ReactNode;
  context?: ReactNode;
  children: ReactNode;
  skipLabel: string;
  footer?: ReactNode;
  theme?: WorkspaceTheme;
}) {
  return (
    <WorkspaceThemeRoot {...(theme ? { theme } : {})} className={styles.workspace}>
      <a href="#workspace-content" className={styles.skipLink}>
        {skipLabel}
      </a>
      {navigation}
      <div className={styles.body}>
        <header className={styles.context}>
          {context}
          <ThemeToggle className="ml-auto inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-current/20 hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600" />
        </header>
        <main id="workspace-content" tabIndex={-1} className={styles.content}>
          {children}
        </main>
        {footer}
      </div>
    </WorkspaceThemeRoot>
  );
}
