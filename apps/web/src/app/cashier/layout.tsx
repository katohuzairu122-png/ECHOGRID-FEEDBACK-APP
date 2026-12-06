import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { isCashierAppAvailable } from '@/lib/cashier/host';
import { InstallCapture } from '@/components/cashier/install-capture';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { Logo } from '@/components/brand';

export const metadata: Metadata = {
  title: 'Tentaship Cashier',
  description: 'Serve customers and handle loyalty at the counter.',
  // The cashier app installs as its own app: its own manifest, scope and start URL.
  manifest: '/cashier/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Tentaship Cashier', statusBarStyle: 'default' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: '#10b981', width: 'device-width', initialScale: 1 };

/**
 * CASHIER-PWA-01 C4. Every cashier route sits under this layout, which is the one availability gate: in production
 * the cashier app exists only on the dedicated cashier host (CASHIER_HOST); anywhere else, including the main site,
 * these routes are a plain 404. This does not depend on middleware, which the production runtime skips.
 */
export default async function CashierLayout({ children }: { children: React.ReactNode }) {
  const host = (await headers()).get('host');
  if (!isCashierAppAvailable(host)) notFound();
  return (
    // data-ws-root puts the cashier app on the shared Day/Night tokens (CX-20); the toggle changes presentation only and never
    // touches a scan, a session or a transaction.
    <div data-ws-root="" className="min-h-dvh bg-neutral-50 text-neutral-900">
      <InstallCapture />
      <div className="flex items-center justify-between gap-3 px-3 pt-2">
        <Logo iconSize={28} />
        <ThemeToggle />
      </div>
      {children}
    </div>
  );
}
