import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { LOCALE_REGISTRY, textDirection } from '@echo-grid-feedback/shared-types';
import { findLegalDocument, parseLegalText, type PublicLegalVersion } from '@/lib/legal/legal-center';

const languageName = (tag: string | null) => (tag && tag in LOCALE_REGISTRY ? LOCALE_REGISTRY[tag as keyof typeof LOCALE_REGISTRY].nativeName : (tag ?? ''));

/** Formats a calendar date from the API (YYYY-MM-DD or ISO) without converting it through the viewer's time zone. */
function formatDate(value: string | null, locale: string, fallback: string): string {
  if (!value) return fallback;
  const d = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  return Number.isNaN(d.getTime()) ? fallback : new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(d);
}

export function LegalDocumentView({
  version, translationUnavailableFor, contactEmail, historyHref, downloadHref, currentHref,
}: Readonly<{
  version: PublicLegalVersion; translationUnavailableFor?: string | null; contactEmail?: string | null;
  historyHref: string; downloadHref: string; currentHref?: string | null;
}>) {
  const t = useTranslations('legal');
  const uiLocale = useLocale();
  const doc = findLegalDocument(version.slug);
  const { blocks, toc } = parseLegalText(version.body ?? '');
  const governing = version.governingLocale ?? version.locale;
  const notRecorded = t('meta.notRecorded');
  const dir = textDirection(version.locale);
  const meta: Array<[string, string]> = [
    [t('meta.version'), String(version.versionNo)],
    [t('meta.effective'), formatDate(version.effectiveDate, uiLocale, notRecorded)],
    [t('meta.updated'), formatDate(version.publishedAt, uiLocale, notRecorded)],
    [t('meta.language'), languageName(governing)],
    [t('meta.jurisdiction'), version.jurisdiction === 'GLOBAL' ? t('meta.global') : version.jurisdiction],
  ];
  return (
    <article className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-8">
      <h1 className="text-2xl font-bold text-neutral-950 sm:text-3xl">{version.title}</h1>
      {doc ? <p className="mt-1 text-sm text-neutral-500">{t(`docs.${doc.key}`)}</p> : null}
      {version.status === 'superseded' ? (
        <p role="note" className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {t('supersededBanner', { n: version.versionNo })}{' '}
          {currentHref ? <Link href={currentHref} className="font-medium underline">{t('viewCurrent')}</Link> : null}
        </p>
      ) : null}
      {translationUnavailableFor ? (
        <p role="note" className="mt-4 rounded-md border border-neutral-300 bg-neutral-50 p-3 text-sm text-neutral-800">
          {t('translationUnavailable', { language: languageName(translationUnavailableFor), governing: languageName(governing) })}
        </p>
      ) : null}
      <dl className="mt-5 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {meta.map(([label, value]) => (
          <div key={label} className="flex gap-2"><dt className="font-medium text-neutral-600">{label}:</dt><dd className="text-neutral-900">{value}</dd></div>
        ))}
      </dl>
      <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <a href={downloadHref} className="font-medium text-brand-700 underline" download>{t('download')}</a>
        <Link href={historyHref} className="font-medium text-brand-700 underline">{t('historyLink')}</Link>
      </div>
      {toc.length > 0 ? (
        <nav aria-label={t('toc')} className="mt-6 rounded-xl bg-neutral-50 p-4">
          <h2 className="text-sm font-semibold text-neutral-900">{t('toc')}</h2>
          <ol className="mt-2 space-y-1 text-sm">
            {toc.map((entry) => (
              <li key={entry.id} className={entry.level === 3 ? 'ps-4' : entry.level === 4 ? 'ps-8' : ''}>
                <a href={`#${entry.id}`} className="text-brand-700 underline">{entry.text}</a>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      <div lang={version.locale} dir={dir} className="mt-8 max-w-[72ch] space-y-4 text-base leading-7 text-neutral-800">
        {blocks.map((block, i) => {
          if (block.type === 'heading') {
            const Tag = (`h${block.level}`) as 'h2' | 'h3' | 'h4';
            return <Tag key={i} id={block.id} className="scroll-mt-6 pt-4 text-xl font-semibold text-neutral-950">{block.text}</Tag>;
          }
          if (block.type === 'list') return <ul key={i} className="list-disc space-y-1 ps-6">{block.items.map((item, j) => <li key={j}>{item}</li>)}</ul>;
          return <p key={i} className="whitespace-pre-line">{block.text}</p>;
        })}
      </div>
      <section aria-labelledby="legal-contact" className="mt-10 border-t border-neutral-200 pt-5 text-sm">
        <h2 id="legal-contact" className="font-semibold text-neutral-900">{t('contactHeading')}</h2>
        {contactEmail
          ? <p className="mt-1"><a href={`mailto:${contactEmail}`} className="text-brand-700 underline">{contactEmail}</a></p>
          : <p className="mt-1 text-neutral-600">{t('contactNotConfigured')}</p>}
      </section>
    </article>
  );
}
