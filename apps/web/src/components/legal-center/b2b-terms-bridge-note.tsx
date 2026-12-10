'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { b2bLegalCenterHref, type B2bTermsBridge } from '@/lib/legal/business-agreement';

/**
 * LEGAL-CENTER-01G: an honest status line about B2B participation terms. It never offers acceptance (the existing B2B terms flow owns that) and
 * never claims approval: a Legal Center publication alone does not activate B2B terms.
 */
export function B2bTermsBridgeNote({ status }: { status: B2bTermsBridge }) {
  const t = useTranslations('legal.b2bTerms');
  const read = useTranslations('legal.communityTerms');
  let body: React.ReactNode;
  switch (status.state) {
    case 'no_published_terms':
      body = <p>{t('noPublished')}</p>;
      break;
    case 'awaiting_b2b_activation':
      body = (<><p>{t('awaiting', { version: status.legalCenter.versionNo })}</p>
        <p><Link href={b2bLegalCenterHref(status.legalCenter)} className="font-medium text-brand-700 underline">{read('readLegalCenter')}</Link></p></>);
      break;
    case 'available':
      body = (<>
        <p>{t('available', { version: status.b2b.version, date: status.b2b.effectiveAt.slice(0, 10) })}</p>
        {status.match === 'identical' && status.legalCenter ? <p><Link href={b2bLegalCenterHref(status.legalCenter)} className="font-medium text-brand-700 underline">{read('readLegalCenter')}</Link></p> : null}
        {status.match === 'different' && status.legalCenter ? <p>{t('different', { version: status.legalCenter.versionNo })}</p> : null}
      </>);
      break;
  }
  return (
    <section role="status" aria-labelledby="b2b-terms-bridge-title" data-testid="b2b-terms-bridge" className="flex flex-col gap-1 rounded-md border border-neutral-200 p-3 text-sm">
      <h2 id="b2b-terms-bridge-title" className="font-medium">{t('title')}</h2>
      {body}
    </section>
  );
}
