'use client';

import { useEffect, useRef } from 'react';
import { markCustomerConversationReadAction } from '@/lib/actions/messaging-customer';
import { refreshUnreadCount } from '@/lib/unread-store';

/** Only an opened, visible thread may mark messages read, never a Next.js prefetch. */
export function MarkThreadRead({ businessId, unreadMessageId }: { businessId: string; unreadMessageId: string }) {
  const attempted = useRef<string | null>(null);
  useEffect(() => {
    const readWhenVisible = () => {
      if (document.visibilityState !== 'visible' || attempted.current === unreadMessageId) return;
      attempted.current = unreadMessageId;
      void markCustomerConversationReadAction(businessId)
        .then((ok) => { if (ok) refreshUnreadCount('customer-messages'); })
        .catch(() => { /* A read receipt must not block viewing or replying. */ });
    };
    readWhenVisible();
    document.addEventListener('visibilitychange', readWhenVisible);
    return () => document.removeEventListener('visibilitychange', readWhenVisible);
  }, [businessId, unreadMessageId]);
  return null;
}
