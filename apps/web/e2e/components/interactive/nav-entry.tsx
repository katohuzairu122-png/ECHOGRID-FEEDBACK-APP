import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { ThemeProvider } from '@/components/theme/theme-provider';
import { WorkspaceNavigation } from '@/components/workspace/workspace-navigation';
import { WorkspaceShell } from '@/components/workspace/workspace-shell';
import { LanguageSelector } from '@/components/language-selector';
import { MetricCard } from '@/components/workspace/overview-components';
import styles from '@/components/workspace/workspace.module.css';

/**
 * NAV-UI-02 fixture: the REAL workspace shell, navigation and compact language selector, hydrated, with the page language's real catalogue. The language action is a stand-in
 * and the unread badges are left out (they poll the API). Synthetic labels and routes only. `?theme=light|dark` chooses Day or Night.
 */
const locale = document.documentElement.lang;
const messages = (window as unknown as { __MESSAGES__: Record<string, unknown> }).__MESSAGES__;
const params = new URLSearchParams(location.search);
const consoleView = params.get('view') === 'console';
const L = (window as unknown as { __NAV_LABELS__: Record<string, string> }).__NAV_LABELS__;
const customerItems = [
  { href: '/loyalty/dashboard/community', label: L.community!, icon: 'users' as const },
  { href: '/loyalty/dashboard/messages', label: L.messages!, icon: 'chat' as const },
  { href: '/loyalty/dashboard/notifications', label: L.alerts!, icon: 'bell' as const },
  { href: '/loyalty/dashboard/profile', label: L.profile!, icon: 'users' as const },
  { href: '/loyalty/dashboard/qr', label: L.qr!, icon: 'qr' as const },
  { href: '/loyalty/dashboard/loyalties', label: L.loyalty!, icon: 'star' as const },
];
const businessItems = [
  { href: '/dashboard/community', label: L.bizCommunity!, icon: 'users' as const },
  { href: '/dashboard/loyalty', label: L.bizLoyalty!, icon: 'star' as const },
  { href: '/dashboard/messages', label: L.bizMessages!, icon: 'chat' as const },
];
const items = consoleView ? businessItems : customerItems;
createRoot(document.getElementById('root')!).render(
  <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}>
    <ThemeProvider initialPreference={params.get('theme') === 'light' ? 'light' : 'dark'}>
      <WorkspaceShell
        {...(consoleView ? {} : { footer: null })}
        {...(consoleView ? { density: 'compact' as const, wrapToolbar: true, home: { href: '/dashboard', label: 'Home' }, context: (<><p className="text-sm font-semibold">A business with a rather long trading name</p><select aria-label="Business" className="min-h-11 max-w-full rounded-md border px-2 text-sm"><option>Main branch with a long name</option></select><a href="/dashboard/inbox" className="inline-flex min-h-11 items-center rounded-full border px-3 text-sm">Inbox 12</a></>) } : {})}
        skipLabel={L.skip!}
        theme={params.get('theme') === 'light' ? 'light' : 'dark'}
        navigation={
          <WorkspaceNavigation
            label={L.workspace!}
            menuLabel={L.menu!}
            moreLabel={L.menu!}
            closeLabel={L.close!}
            home={consoleView ? '/dashboard' : '/loyalty/dashboard'}
            persistentDarkChrome
            primaryHrefs={items.slice(0, consoleView ? 3 : 4).map((item) => item.href)}
            items={items}
            utilities={<LanguageSelector compact />}
          />
        }
      >
        {consoleView ? (
          <div className={styles.metricGrid} data-testid="metrics">
            {['Customers', 'Visits this month', 'Points issued', 'Rewards redeemed', 'Open surveys', 'Average rating'].map((label, i) => (
              <MetricCard key={label} label={label} value={i === 5 ? '—' : String(i * 137)} hint="Synthetic figure" icon="users" />
            ))}
          </div>
        ) : (
          <>
            <h1>Fixture content</h1>
            <p>Synthetic page body used to check the navigation at each width.</p>
          </>
        )}
      </WorkspaceShell>
    </ThemeProvider>
  </NextIntlClientProvider>,
);
