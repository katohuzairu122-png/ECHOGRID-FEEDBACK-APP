import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { isCashierHost } from '@/lib/cashier/host';
import { cashierManifest } from '@/lib/cashier/manifest';
import { isStagingEnvironment } from '@/lib/environment-label';

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  // CASHIER-PWA-01 C4: on the dedicated cashier origin the app that installs is the cashier app, so the root manifest
  // URL (which every page links to) answers with the cashier manifest there. Anywhere else it is unchanged.
  if (isCashierHost((await headers()).get('host'))) return cashierManifest();
  const staging = isStagingEnvironment();
  return {
    name: staging ? 'Tentaship (STAGING)' : 'Tentaship',
    short_name: staging ? 'STAGING' : 'Tentaship',
    description: 'One account. Every loyalty.',
    start_url: '/',
    scope: '/',
    theme_color: '#031824', // approved navy; the live browser chrome follows the Day/Night choice (ThemeProvider)
    background_color: '#031824', // splash background matches the default dark presentation
    display: 'standalone',
    icons: [
      { src: '/icon', sizes: '32x32', type: 'image/png' },
      { src: '/apple-icon', sizes: '180x180', type: 'image/png' },
      // 192x192 + 512x512 are the pair Chrome's installability check
      // actually looks for -- the two above are too small to qualify.
      { src: '/pwa-icon-192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa-icon-512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      // The same opaque navy artwork, declared maskable so Android crops it to its icon shape instead of adding its own backing colour.
      { src: '/pwa-icon-192', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/pwa-icon-512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
