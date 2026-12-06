import { getTranslations } from 'next-intl/server';
import { startCommercialInquiry } from '@/lib/actions/b2b-engagement';

export async function InquiryForm({ handle, listingId = null }: { handle: string; listingId?: string | null }) {
  const t = await getTranslations('b2b.engagement');
  return <details className="mt-4 rounded border p-3">
    <summary className="font-medium">{t('start')}</summary>
    <form className="mt-3 grid gap-2" action={startCommercialInquiry.bind(null, handle, listingId)}>
      <input type="hidden" name="key" value={crypto.randomUUID()} />
      <label>{t('message')}<textarea required name="body" maxLength={4000} className="block w-full rounded border p-2" /></label>
      <button className="w-fit rounded border px-3 py-2">{t('send')}</button>
    </form>
  </details>;
}
