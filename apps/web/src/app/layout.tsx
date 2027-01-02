import type { Metadata, Viewport } from 'next';
import { Poppins } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';
import { textDirection } from '@echo-grid-feedback/shared-types';
import { APP_URL } from '@/lib/app-url';
import { EnvironmentBanner } from '@/components/ds/environment-banner';
import { stagingTitlePrefix } from '@/lib/environment-label';
import { PwaServiceWorkerRegistration } from '@/components/pwa-service-worker-registration';
import { ReportIssueMount } from '@/components/quality/report-issue-mount';
import { TranslationNoticeMount } from '@/components/translation/translation-notice-mount';
import { canPreviewLanguages } from '@/i18n/local-preview';
import { LanguagePreviewProvider } from '@/components/language-runtime-context';
import { formats } from '@/i18n/formats';
import './globals.css';
import { cookies } from 'next/headers';
import { ThemeProvider } from '@/components/theme/theme-provider';
import { THEME_CHROME_COLOR, THEME_COOKIE, THEME_INIT_SCRIPT, initialResolvedTheme, parseThemePreference } from '@/lib/theme';

// Poppins is not a variable font on Google Fonts, so specific weights must
// be listed. Exposed as --font-poppins (applied to <html> below), which
// globals.css's --font-sans already references as its first choice --
// every element gets Poppins by default with no per-component font class
// needed. display: 'swap' avoids invisible text while the webfont loads.
const poppins = Poppins({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-poppins',
  display: 'swap',
});

const TAGLINE = 'One account. Every loyalty.';
const DESCRIPTION = `Tentaship — ${TAGLINE} The loyalty network: one customer account for the loyalty programs of participating businesses, with feedback, rewards and customer insights for businesses. An INFINICUS Company.`;

// ENV-LABEL-01: evaluated per request so the staging Workers show "[STAGING]" in the tab, history and iOS home-screen name; production is unchanged.
export function generateMetadata(): Metadata {
  const prefix = stagingTitlePrefix();
  return {
  metadataBase: new URL(APP_URL),
  title: { default: `${prefix}Tentaship`, template: `${prefix}%s · Tentaship` },
  description: DESCRIPTION,
  openGraph: {
    title: 'Tentaship',
    description: DESCRIPTION,
    siteName: 'Tentaship',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Tentaship',
    description: DESCRIPTION,
  },
  // iOS ignores manifest.ts's display/theme_color for "Add to Home Screen";
  // these are the meta tags Safari actually reads for the same effect.
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: `${prefix}Tentaship`,
  },
  };
}

export const viewport: Viewport = {
  // Default (dark) browser chrome; the theme provider updates it when the person switches Day/Night (CX-23).
  themeColor: THEME_CHROME_COLOR.dark,
};

/**
 * Wraps the whole app in a NextIntlClientProvider using the request-level
 * locale/messages resolved by i18n/request.ts (i18n & Multi-Currency
 * Block 2) -- every page gets a valid translation context by default, even
 * ones that don't need a locale different from that default. The
 * customer dashboard subtree and the two anonymous QR pages nest their own
 * provider further down the tree to override this with a specific
 * business's locale; see i18n/request.ts's top comment for the full
 * 3-context design.
 */
export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [locale, messages, languagePreview] = await Promise.all([getLocale(), getMessages(), canPreviewLanguages()]);
  const themePreference = parseThemePreference((await cookies()).get(THEME_COOKIE)?.value);
  // The FULL catalogue on every page. A root layout is not re-rendered by client-side navigation, so any path-dependent subset chosen here goes stale: a click
  // from the landing page to sign-in used to show raw keys (see i18n/client-namespaces.ts). Correctness first; PERF-01 trimming needs per-segment providers.
  const clientMessages = messages;

  return (
    <html
      lang={locale}
      dir={textDirection(locale)}
      className={poppins.variable}
      data-theme={initialResolvedTheme(themePreference)}
      suppressHydrationWarning
    >
      <head>
        {/* Sets data-theme before first paint (no flash). Reads only the non-sensitive theme cookie and the device preference. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        {/* `formats` passed explicitly rather than relied on being inherited
            from i18n/request.ts through the server context. Same reasoning as
            wrangler.toml's explicit NODE_ENV: inheritance here probably works,
            but "probably" is not worth a silent fallback to String(date)
            across 18 call sites, and the prop costs nothing. */}
        <ThemeProvider initialPreference={themePreference}>
          <NextIntlClientProvider locale={locale} messages={clientMessages} formats={formats}>
            <LanguagePreviewProvider enabled={languagePreview}>
              {languagePreview && <p lang="en" dir="ltr" className="px-3 py-1 text-center text-xs" role="status">Local language preview. Drafts are not approved for release.</p>}
              <EnvironmentBanner />
              <TranslationNoticeMount />
              {children}
              <ReportIssueMount />
            </LanguagePreviewProvider>
          </NextIntlClientProvider>
        </ThemeProvider>
        <PwaServiceWorkerRegistration />
      </body>
    </html>
  );
}
