import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { onCashierHost } from '@/lib/cashier/host-guard';
import { KioskTerminal } from '@/components/kiosk/kiosk-terminal';

export const metadata: Metadata = { title: 'Kiosk', robots: { index: false, follow: false } };

/** CCP-FINAL-04: the paired kiosk terminal screen (see KioskTerminal). Holds no data of its own; every action authenticates with the terminal credential. Not served on the cashier-only origin. */
export default async function KioskPage() {
  if (await onCashierHost()) notFound();
  return <KioskTerminal />;
}
