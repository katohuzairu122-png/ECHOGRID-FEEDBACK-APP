import { redirect } from 'next/navigation';

// OPS-COR-01A: cashier management lives in Business Account > Branch Management > Cashiers. The old address keeps working.
export default async function LegacyCashierAccounts({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const { branch } = await searchParams;
  redirect(branch ? `/dashboard/branches/cashiers?branch=${encodeURIComponent(branch)}` : '/dashboard/branches/cashiers');
}
