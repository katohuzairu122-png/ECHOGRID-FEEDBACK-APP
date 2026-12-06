import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { reviewCatalogueAction } from '@/lib/actions/b2b-catalogue';
import { getCurrentUser } from '@/lib/platform';
import { publicMediaUrl } from '@/lib/public-media';

const root = '/platform/business-network/catalogue';
type Entry = {
  id: string; version: number; name: string; description: string; businessName: string;
  imageAssetId: string | null; unit: string | null; coverage: string | null;
};

export default async function CatalogueReviewPage({ searchParams }: { searchParams: Promise<{ offset?: string; notice?: string }> }) {
  const user = await getCurrentUser();
  if (user?.platformRole !== 'admin' || user.impersonatedBy !== null) notFound();
  const t = await getTranslations('b2b.catalogue');
  const params = await searchParams;
  const offset = params.offset && /^\d{1,5}$/.test(params.offset) ? Number(params.offset) : 0;
  let result;
  try {
    result = await apiFetch<{ data: Entry[]; page: { hasMore: boolean } }>(`/platform/b2b/catalogue/review?offset=${offset}`, { cache: 'no-store' });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    return <p role="alert">{t('error')}</p>;
  }
  return <main className="mx-auto grid max-w-4xl gap-4 p-4 md:p-8">
    <Link href="/platform/business-network" className="underline">{t('back')}</Link>
    <h1 className="text-3xl font-semibold">{t('reviewTitle')}</h1>
    {(params.notice === 'saved' || params.notice === 'error') && <p role={params.notice === 'saved' ? 'status' : 'alert'}>{t(params.notice)}</p>}
    {result.data.length === 0 && <p>{t('empty')}</p>}
    {result.data.map((row) => {
      const image = publicMediaUrl(row.imageAssetId);
      return <section className="grid gap-3 rounded-xl border p-4" key={row.id}>
        <h2 className="font-semibold">{row.name} · {row.businessName}</h2>
        <p className="whitespace-pre-wrap break-words">{row.description}</p>
        {image && <img src={image} alt="" width={120} height={120} loading="lazy" className="size-28 rounded object-cover" />}
        {row.unit && <p>{t('unit')}: {row.unit}</p>}
        {row.coverage && <p>{t('coverage')}: {row.coverage}</p>}
        <form action={reviewCatalogueAction} className="grid gap-3">
          <input type="hidden" name="id" value={row.id} /><input type="hidden" name="version" value={row.version} />
          <label>{t('reason')}<textarea name="reason" maxLength={500} required className="block w-full rounded border p-2" /></label>
          <div className="flex gap-3">
            <button name="decision" value="approve" className="rounded border px-4 py-2">{t('approve')}</button>
            <button name="decision" value="reject" className="rounded border px-4 py-2">{t('reject')}</button>
          </div>
        </form>
      </section>;
    })}
    <nav aria-label={t('page')} className="flex gap-3">
      {offset > 0 && <Link href={`${root}?offset=${Math.max(0, offset - 20)}`}>{t('previous')}</Link>}
      {result.page.hasMore && <Link href={`${root}?offset=${offset + 20}`}>{t('next')}</Link>}
    </nav>
  </main>;
}
