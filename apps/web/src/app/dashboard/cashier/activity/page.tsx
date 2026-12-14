import { redirect } from 'next/navigation';

// OPS-COR-01A: moved under Branch Management > Cashiers. Filters are preserved.
export default async function LegacyCashierActivity({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === 'string') q.set(k, v);
  redirect(`/dashboard/branches/cashiers/activity${q.size ? `?${q}` : ''}`);
}
