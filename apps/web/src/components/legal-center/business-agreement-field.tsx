'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { businessAgreementHref, type BusinessAgreementRequirement } from '@/lib/legal/business-agreement';

/**
 * LEGAL-CENTER-01G: a required, never pre-checked acceptance of the Business Services Agreement, separate from the Terms of Service and from
 * B2B participation terms. The version id rides in a hidden field; the server re-validates it and refuses anything that is not the current text.
 */
export function BusinessAgreementField({ requirement }: { requirement: BusinessAgreementRequirement }) {
  const t = useTranslations('legal.businessAgreement');
  const { agreement } = requirement;
  return (
    <fieldset className="flex flex-col gap-2 border-0 p-0">
      <input type="hidden" name="agreementVersionId" value={agreement.versionId} />
      <input type="hidden" name="agreementLocale" value={agreement.locale} />
      <div className="flex items-start gap-2">
        <input id="acceptBusinessAgreement" name="acceptBusinessAgreement" type="checkbox" required className="mt-1 h-4 w-4 rounded border-neutral-300 text-brand-700" />
        <label htmlFor="acceptBusinessAgreement" className="text-sm leading-5 text-neutral-700">
          {t.rich('label', {
            agreement: (chunks) => <Link href={businessAgreementHref(agreement)} target="_blank" rel="noopener" className="font-medium text-brand-700 underline">{chunks}</Link>,
            version: agreement.versionNo,
          })}
        </label>
      </div>
    </fieldset>
  );
}
