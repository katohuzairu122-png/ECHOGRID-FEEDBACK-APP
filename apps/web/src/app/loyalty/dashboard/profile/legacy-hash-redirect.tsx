'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

const TARGETS: Record<string, string> = {
  '#account-information': '/loyalty/dashboard/profile/account',
  '#password-security': '/loyalty/dashboard/profile/security',
  '#privacy-permissions': '/loyalty/dashboard/profile/privacy',
  '#notification-preferences': '/loyalty/dashboard/profile/notifications',
  '#language-region': '/loyalty/dashboard/profile/language',
  '#help-support': '/loyalty/dashboard/profile/help',
  '#account-management': '/loyalty/dashboard/profile/manage',
};

/** Old bookmarks and emails pointed at /profile#<section>. A hash never reaches the server, so map it to the section page on the client. */
export function LegacyHashRedirect() {
  const router = useRouter();
  useEffect(() => {
    const target = TARGETS[window.location.hash];
    if (target) router.replace(target);
  }, [router]);
  return null;
}
