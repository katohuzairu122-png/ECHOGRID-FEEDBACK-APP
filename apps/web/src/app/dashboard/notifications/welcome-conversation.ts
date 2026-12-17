'use server';

import { redirect } from 'next/navigation';
import { getActiveBusiness } from '@/lib/business';
import { startConversationAction } from '@/lib/actions/messaging';

/** Never start a conversation in a different active business after switching tabs.
 * The existing messaging API rechecks membership, consent, status and messages:send. */
export async function welcomeConversation(businessId: string, customerId: string): Promise<void> {
  const business = await getActiveBusiness();
  if (!business || business.id !== businessId) redirect('/dashboard/notifications');
  await startConversationAction(customerId);
}
