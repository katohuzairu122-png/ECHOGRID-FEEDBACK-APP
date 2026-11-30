import { redirect } from 'next/navigation';

/** Keep the former customer dashboard URL as a compatibility alias. */
export default function LoyaltyCustomerDashboardPage(): never {
  redirect('/loyalty/dashboard/community');
}
