import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { LegalShell } from '@/components/legal-center/legal-shell';
import { loadLegalIndex } from '@/lib/legal/legal-center-api';
import { LEGAL_DOCUMENTS } from '@/lib/legal/legal-center';

/** Built per request: availability comes from the public legal API and must not be baked in at build time. */
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Legal Center' };

export default async function LegalCenterPage() {
  const t = await getTranslations('legal');
  const index = await loadLegalIndex();
  const published = new Set(index.state === 'ok' ? index.value.filter((d) => d.published.length > 0).map((d) => d.slug) : []);
  return (
    <LegalShell>
      <h1 className="text-3xl font-bold text-neutral-950">{t('centerTitle')}</h1>
      <p className="mt-2 max-w-prose text-neutral-600">{t('centerIntro')}</p>
      {index.state === 'error' ? <p role="status" className="mt-4 rounded-md bg-white p-3 text-sm text-neutral-700">{t('loadError')}</p> : null}
      <ul className="mt-6 grid gap-3 sm:grid-cols-2">
        {LEGAL_DOCUMENTS.map((d) => {
          const available = published.has(d.slug);
          return (
            <li key={d.slug} className="rounded-xl border border-neutral-200 bg-white p-4">
              <Link href={`/legal/${d.slug}`} className="font-semibold text-brand-700 underline">{t(`docs.${d.key}`)}</Link>
              <p className={`mt-1 text-xs ${available ? 'text-emerald-700' : 'text-neutral-500'}`}>
                {available ? t('status.available') : t('status.unavailable')}
              </p>
            </li>
          );
        })}
      </ul>
    </LegalShell>
  );
}
