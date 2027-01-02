import { getTranslations } from 'next-intl/server';
import { startCommercialInquiry } from '@/lib/actions/b2b-engagement';
import { SubmitButton } from '@/components/ui/submit-button';

export async function InquiryForm({ handle, listingId = null }: { handle: string; listingId?: string | null }) {
  const t = await getTranslations('b2b.engagement');
  return <details className="mt-4 rounded-md border border-neutral-300 bg-white p-3 text-sm text-neutral-900">
    <summary className="font-medium">{t('start')}</summary>
    <form className="mt-3 grid gap-2" action={startCommercialInquiry.bind(null, handle, listingId)}>
      <input type="hidden" name="key" value={crypto.randomUUID()} />
      <label>{t('message')}<textarea required name="body" maxLength={4000} className="block w-full rounded-md border border-neutral-300 bg-white p-2 text-sm text-neutral-900" /></label>
      <SubmitButton className="w-fit rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50">{t('send')}</SubmitButton>
    </form>
  </details>;
}
