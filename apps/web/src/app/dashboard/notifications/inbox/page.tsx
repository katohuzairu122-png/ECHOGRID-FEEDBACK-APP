import { redirect } from 'next/navigation';
import { getActiveBusiness } from '@/lib/business';
import { OperationalInboxPage } from '@/components/workspace/operational-inbox-page';
export default async function Page({searchParams}:{searchParams:Promise<{unread?:string;offset?:string}>}) {
  const business=await getActiveBusiness();
  if (!business) redirect('/dashboard');
  return <OperationalInboxPage scope="business" businessId={business.id} query={await searchParams}/>;
}
