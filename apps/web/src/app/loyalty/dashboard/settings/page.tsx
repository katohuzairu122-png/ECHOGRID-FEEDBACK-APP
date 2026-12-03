import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function CustomerSettingsPage(): never {
  redirect('/loyalty/dashboard/profile#account-information');
}
