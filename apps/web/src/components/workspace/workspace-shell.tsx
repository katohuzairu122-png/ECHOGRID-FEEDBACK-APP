import type { ReactNode } from 'react';
import Link from 'next/link';
import { Logo } from '@/components/brand';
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
  home,
  wrapToolbar,
  themeInMenu,
  brandIdentity,
}: {
  navigation: ReactNode;
  context?: ReactNode;
  children: ReactNode;
  skipLabel: string;
  footer?: ReactNode;
  theme?: WorkspaceTheme;
  /** Top-of-page back navigation (NAV-D04): `home` is the workspace home, where no back button is shown. */
  back?: { home: string; label: string; roots?: string[] };
  /** `compact`: the information-dense administration shell (ADMIN-UX-01B/I): a slim sticky toolbar, tighter spacing, a collapsed legal section. */
  density?: 'compact';
  /** Compact density hides the separate mobile header, so the toolbar carries the logo (below 1024 px; the sidebar has it above). */
  home?: { href: string; label: string };
  /** Toolbars with many variable controls (business and customer consoles) may wrap to a second row instead of overflowing. */
  wrapToolbar?: boolean;
  /** The theme toggle is not shown in the toolbar: the caller places it in the toolbar's overflow menu (OD-02 A). */
  themeInMenu?: boolean;
  /** TPAS-06: owner-approved visible wordmark in compact business navigation on phones. The sidebar already carries it on desktop. */
  brandIdentity?: boolean;
}) {
  // GCLAP-01: the legal label and company name are one slim line at the end of the page in normal flow (the full legal links open from it).
  const resolvedFooter = footer ?? <CompactLegalFooter />;
  return (
    <WorkspaceThemeRoot {...(theme ? { theme } : {})} {...(density ? { density } : {})} {...(wrapToolbar ? { wrapToolbar } : {})} className={styles.workspace}>
      <a href="#workspace-content" className={styles.skipLink}>
        {skipLabel}
      </a>
      {navigation}
      <div className={styles.body}>
        <header className={styles.context}>
          {density === 'compact' && brandIdentity && (
            <div className={styles.mobileBrandIdentity} data-testid="workspace-brand"><Logo variant="mono" iconSize={20} /></div>
          )}
          {density === 'compact' && back && <BackButton home={back.home} label={back.label} compact {...(back.roots ? { roots: back.roots } : {})} />}
          {density === 'compact' && home && !brandIdentity && (
            <Link href={home.href} aria-label={home.label} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 lg:hidden">
              <Logo variant="icon" iconSize={28} />
            </Link>
          )}
          {context}
          {!themeInMenu && <ThemeToggle className="ml-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-current/20 hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600" />}
        </header>
        <main id="workspace-content" data-guide="workspace-content" tabIndex={-1} className={styles.content}>
          {back && density !== 'compact' && <BackButton home={back.home} label={back.label} />}
          {children}
        </main>
        <div className={styles.lockedFooter} data-testid="locked-footer">{resolvedFooter}</div>
      </div>
    </WorkspaceThemeRoot>
  );
}
