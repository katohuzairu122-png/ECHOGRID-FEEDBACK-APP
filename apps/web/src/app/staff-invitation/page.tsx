import type { Metadata } from 'next';
import { hasSession } from '@/lib/session';
import { Logo } from '@/components/brand';
import { StaffInvitationAccept } from './staff-invitation-accept';

// The emailed link is /platform/staff/accept#token=... (rewritten here, see next.config.ts). The token lives in the URL fragment, which browsers
// never send to a server, and the client strips it from the address bar on arrival. No referrer is sent from this page.
export const metadata: Metadata = { referrer: 'no-referrer', robots: { index: false, follow: false } };

export default async function StaffInvitationPage() {
  const signedIn = await hasSession();
  return (
    <main data-ws-root="" className="flex min-h-screen flex-col items-center justify-center gap-8 bg-neutral-50 p-8">
      <Logo variant="full" iconSize={40} />
      <StaffInvitationAccept signedIn={signedIn} />
    </main>
  );
}
