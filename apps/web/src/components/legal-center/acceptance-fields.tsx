'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { acceptanceVersionHref, type AcceptanceRequirements } from '@/lib/legal/legal-acceptance';

/**
 * LEGAL-CENTER-01D: the separate acceptance controls. Terms: a required checkbox (never pre-checked). Privacy: presented with a
 * link to the exact version, no checkbox (it is information, not a consent). Marketing: its own optional checkbox, unchecked.
 * The version ids ride in hidden fields; the server re-validates them and refuses anything that is not the current published text.
 */
export function AcceptanceFields({ requirements, locale, showMarketing = true }: {
  requirements: AcceptanceRequirements; locale: string; showMarketing?: boolean;
}) {
  const t = useTranslations('legal.acceptance');
  const { terms, privacy } = requirements;
  if (!terms || !privacy) return null;
  const link = (href: string) => (chunks: React.ReactNode) => (
    <Link href={href} target="_blank" rel="noopener" className="font-medium text-brand-700 underline">{chunks}</Link>
  );
  return (
    <fieldset className="flex flex-col gap-3 border-0 p-0">
      <input type="hidden" name="termsVersionId" value={terms.versionId} />
      <input type="hidden" name="privacyVersionId" value={privacy.versionId} />
      <input type="hidden" name="legalLocale" value={locale} />
      <div className="flex items-start gap-2">
        <input id="acceptTerms" name="acceptTerms" type="checkbox" required className="mt-1 h-4 w-4 rounded border-neutral-300 text-brand-700" />
        <label htmlFor="acceptTerms" className="text-sm leading-5 text-neutral-700">
          {t.rich('termsLabel', { terms: link(acceptanceVersionHref(terms)), version: terms.versionNo })}
        </label>
      </div>
      <p className="text-sm leading-5 text-neutral-700">
        {t.rich('privacyLabel', { privacy: link(acceptanceVersionHref(privacy)), version: privacy.versionNo })}
      </p>
      {showMarketing ? (
        <div className="flex items-start gap-2">
          <input id="marketingOptIn" name="marketingOptIn" type="checkbox" className="mt-1 h-4 w-4 rounded border-neutral-300 text-brand-700" />
          <label htmlFor="marketingOptIn" className="text-sm leading-5 text-neutral-700">{t('marketingLabel')}</label>
        </div>
      ) : null}
    </fieldset>
  );
}
