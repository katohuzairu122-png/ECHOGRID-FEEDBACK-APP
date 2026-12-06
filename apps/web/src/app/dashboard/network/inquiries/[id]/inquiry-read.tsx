'use client';

import { useEffect, useRef } from 'react';
import { markInquiryRead } from '@/lib/actions/b2b-engagement';

export function InquiryRead({ inquiryId, ids }: { inquiryId: string; ids: string[] }) {
  const attempted = useRef('');
  const key = ids.join(',');
  useEffect(() => {
    const read = () => {
      if (!key || attempted.current === key || document.visibilityState !== 'visible') return;
      attempted.current = key;
      void markInquiryRead(inquiryId, key.split(',')).catch(() => { attempted.current = ''; });
    };
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, [inquiryId, key]);
  return null;
}
