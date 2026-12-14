import { redirect } from 'next/navigation';

// OPS-COR-01A: moved under Branch Management > Cashiers.
export default function LegacyCashierInvitations() {
  redirect('/dashboard/branches/cashiers/invitations');
}
