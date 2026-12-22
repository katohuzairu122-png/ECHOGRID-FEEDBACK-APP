'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';

/** The guided join link a business can share: it opens the customer's getting-started guide with this business already found. */
export function guidedJoinLink(token: string, origin: string): string {
  return new URL('/loyalty/dashboard/loyalties?join=' + encodeURIComponent(token), origin).href;
}

/** UGS-02: copy the business's guided join link. Copying is the only action; the link itself grants nothing (joining still needs consent). */
export function JoinLinkCopy({ link }: { link: string }) {
  const g = useTranslations('loyalty.guidance.business.steps.enrollment');
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-1" data-testid="ugs-join-link">
      <p className="text-sm">{g('link')}</p>
      <p className="break-all rounded-md bg-neutral-50 p-2 font-mono text-xs" dir="ltr">{link}</p>
      <Button type="button" variant="outline" size="sm" onClick={() => {
        void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => setCopied(false));
      }}>{g('copyLink')}</Button>
      {copied ? <p role="status" className="text-sm">{g('copied')}</p> : null}
    </div>
  );
}
