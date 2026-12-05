import { notFound } from 'next/navigation';
import { getNotificationPreferences, getNotifications } from '@/lib/community-social';
import { NotificationsView } from './notifications-view';

export default async function NotificationsPage() {
  const [list, prefs] = await Promise.all([getNotifications(), getNotificationPreferences()]);
  if (list.status === 'off') notFound();
  return <NotificationsView list={list} prefs={prefs} />;
}
