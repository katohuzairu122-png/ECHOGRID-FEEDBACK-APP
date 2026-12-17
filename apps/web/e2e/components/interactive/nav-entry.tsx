import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { ThemeProvider } from '@/components/theme/theme-provider';
import { WorkspaceNavigation } from '@/components/workspace/workspace-navigation';
import { WorkspaceShell } from '@/components/workspace/workspace-shell';
import { LanguageSelector } from '@/components/language-selector';

/**
 * NAV-UI-02 fixture: the REAL workspace shell, navigation and compact language selector, hydrated, with the page language's real catalogue. The language action is a stand-in
 * and the unread badges are left out (they poll the API). Synthetic labels and routes only. `?theme=light|dark` chooses Day or Night.
 */
const locale = document.documentElement.lang;
const messages = (window as unknown as { __MESSAGES__: Record<string, unknown> }).__MESSAGES__;
const params = new URLSearchParams(location.search);
const L = (window as unknown as { __NAV_LABELS__: Record<string, string> }).__NAV_LABELS__;
const items = [
  { href: '/loyalty/dashboard/community', label: L.community!, icon: 'users' as const },
  { href: '/loyalty/dashboard/messages', label: L.messages!, icon: 'chat' as const },
  { href: '/loyalty/dashboard/notifications', label: L.alerts!, icon: 'bell' as const },
  { href: '/loyalty/dashboard/profile', label: L.profile!, icon: 'users' as const },
  { href: '/loyalty/dashboard/qr', label: L.qr!, icon: 'qr' as const },
  { href: '/loyalty/dashboard/loyalties', label: L.loyalty!, icon: 'star' as const },
];
createRoot(document.getElementById('root')!).render(
  <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}>
    <ThemeProvider initialPreference={params.get('theme') === 'light' ? 'light' : 'dark'}>
      <WorkspaceShell
        footer={null}
        skipLabel={L.skip!}
        theme={params.get('theme') === 'light' ? 'light' : 'dark'}
        navigation={
          <WorkspaceNavigation
            label={L.workspace!}
            menuLabel={L.menu!}
            moreLabel={L.menu!}
            closeLabel={L.close!}
            home="/loyalty/dashboard"
            persistentDarkChrome
            primaryHrefs={items.slice(0, 4).map((item) => item.href)}
            items={items}
            utilities={<LanguageSelector compact />}
          />
        }
      >
        <h1>Fixture content</h1>
        <p>Synthetic page body used to check the navigation at each width.</p>
      </WorkspaceShell>
    </ThemeProvider>
  </NextIntlClientProvider>,
);
