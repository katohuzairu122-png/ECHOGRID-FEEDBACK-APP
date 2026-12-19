import type { ReactNode } from 'react';
import { AppFooter } from '@/components/brand';
import styles from './workspace.module.css';
import { WorkspaceThemeRoot, type WorkspaceTheme } from './workspace-theme';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { BackButton } from './back-button';
import { CompactLegalFooter } from './compact-legal-footer';

/** Presentation-only boundary. Authorization remains in each existing layout/API. */
export function WorkspaceShell({
  navigation,
  context,
  children,
  skipLabel,
  footer,
  theme,
  back,
  density,
}: {
  navigation: ReactNode;
  context?: ReactNode;
  children: ReactNode;
  skipLabel: string;
  footer?: ReactNode;
  theme?: WorkspaceTheme;
  /** Top-of-page back navigation (NAV-D04): `home` is the workspace home, where no back button is shown. */
  back?: { home: string; label: string };
  /** `compact`: the information-dense administration shell (ADMIN-UX-01B/I): a slim sticky toolbar, tighter spacing, a collapsed legal section. */
  density?: 'compact';
}) {
  const resolvedFooter = footer ?? (density === 'compact' ? <CompactLegalFooter /> : <AppFooter />);
  return (
    <WorkspaceThemeRoot {...(theme ? { theme } : {})} {...(density ? { density } : {})} className={styles.workspace}>
      <a href="#workspace-content" className={styles.skipLink}>
        {skipLabel}
      </a>
      {navigation}
      <div className={styles.body}>
        <header className={styles.context}>
          {context}
          <ThemeToggle className="ml-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-current/20 hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600" />
        </header>
        <main id="workspace-content" tabIndex={-1} className={styles.content}>
          {back && <BackButton home={back.home} label={back.label} />}
          {children}
        </main>
        {resolvedFooter}
      </div>
    </WorkspaceThemeRoot>
  );
}
