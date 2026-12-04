import { notFound } from 'next/navigation';
import { isCustomerDeletionWebEnabled } from '@/lib/customer-deletion-config';
import { ManageSection } from '../sections';

export const dynamic = 'force-dynamic';

export default function CustomerAccountManagementPage() {
  if (!isCustomerDeletionWebEnabled()) notFound();
  return <ManageSection />;
}
