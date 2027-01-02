import type { Metadata } from 'next';
import { Logo } from '@/components/brand';
import { AppealAccess } from './appeal-access';

// MASTER-03E: restricted appeals access for suspended and banned customers. Public path (exact match in middleware); it offers identity
// verification, appeal submission and status, appeal correspondence and sign-out only. No referrer, not indexed.
export const metadata: Metadata = { referrer: 'no-referrer', robots: { index: false, follow: false } };

export default function AppealAccessPage() {
  return (
    <main data-ws-root="" className="flex min-h-screen flex-col items-center gap-8 bg-neutral-50 p-6 sm:p-8">
      <Logo variant="full" iconSize={40} />
      <AppealAccess />
    </main>
  );
}
