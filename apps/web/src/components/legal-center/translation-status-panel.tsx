import { useTranslations } from 'next-intl';
import type { LegalLanguageState } from '@/lib/legal/legal-center';

/**
 * LEGAL-CENTER-01I: which languages have an approved translation of this document. English is the governing text; a language
 * without a recorded approval is never presented as a translation of the law. Presentation only; it changes no content.
 */
export function TranslationStatusPanel({ languages }: { languages: Array<{ code: string; name: string; state: LegalLanguageState }> }) {
  const t = useTranslations('legal.translations');
  return (
    <section aria-labelledby="translation-status-title" data-testid="translation-status" className="mt-4 rounded-md border border-neutral-200 bg-white p-3 text-sm">
      <h2 id="translation-status-title" className="font-medium">{t('title')}</h2>
      <p className="mt-1 text-neutral-600">{t('note')}</p>
      <ul className="mt-2 flex flex-col gap-1">
        {languages.map((l) => (
          <li key={l.code} className="flex flex-wrap gap-x-2">
            <span lang={l.code} className="font-medium">{l.name}</span>
            <span className="text-neutral-700">{t(l.state)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
