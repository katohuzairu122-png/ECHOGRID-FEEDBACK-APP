import { redirect } from 'next/navigation';

// OPS-COR-01A: cashier management is no longer part of Loyalty. Old links and bookmarks land on Branch Management > Cashiers.
export default async function LoyaltyCashiersMoved({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const { branch } = await searchParams;
  redirect(branch ? `/dashboard/branches/cashiers?branch=${encodeURIComponent(branch)}` : '/dashboard/branches/cashiers');
}
