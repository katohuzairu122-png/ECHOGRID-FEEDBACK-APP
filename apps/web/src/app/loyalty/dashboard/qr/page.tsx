import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/**
 * CX-LOYALTY-UNIFIED-01: "My customer QR" and "My loyalties" are one page, My Loyalty. Every legacy link to this route (bookmarks, invitation and
 * check-in hand-offs, installed-app shortcuts) lands there with its query string intact. No customer data is read here.
 */
export default async function LegacyCustomerQrPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<never> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, item);
  }
  redirect(query.size ? `/loyalty/dashboard/loyalties?${query}` : '/loyalty/dashboard/loyalties');
}
