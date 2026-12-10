'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { legalCenterRefHref, type CommunityTermsBridge } from '@/lib/legal/community-terms-bridge';

/**
 * LEGAL-CENTER-01F: an honest status line about Community joining. It never offers a way to join (the existing Community offer owns that) and
 * never claims approval: a Legal Center publication alone does not open joining.
 */
export function CommunityTermsBridgeNote({ status }: { status: CommunityTermsBridge }) {
  const t = useTranslations('legal.communityTerms');
  let body: React.ReactNode;
  switch (status.state) {
    case 'no_published_terms':
      body = <p>{t('noPublished')}</p>;
      break;
    case 'awaiting_community_publication':
      body = (
        <>
          <p>{t('awaiting', { version: status.legalCenter.versionNo })}</p>
          <p><Link href={legalCenterRefHref(status.legalCenter)} className="font-medium text-brand-700 underline">{t('readLegalCenter')}</Link></p>
        </>
      );
      break;
    case 'available':
      body = (
        <>
          <p>{t('available', { version: status.community.version, date: status.community.effectiveAt.slice(0, 10) })}</p>
          {status.match === 'identical' && status.legalCenter ? (
            <p>{t('identical', { version: status.legalCenter.versionNo })} <Link href={legalCenterRefHref(status.legalCenter)} className="font-medium text-brand-700 underline">{t('readLegalCenter')}</Link></p>
          ) : null}
          {status.match === 'different' && status.legalCenter ? <p>{t('different', { version: status.legalCenter.versionNo })}</p> : null}
          {status.match === 'not_in_legal_center' ? <p>{t('notInLegalCenter')}</p> : null}
        </>
      );
      break;
  }
  return (
    <section role="status" aria-labelledby="community-terms-bridge-title" data-testid="community-terms-bridge" className="flex flex-col gap-1 rounded-md border border-neutral-200 p-3 text-sm">
      <h2 id="community-terms-bridge-title" className="font-medium">{t('title')}</h2>
      {body}
    </section>
  );
}
