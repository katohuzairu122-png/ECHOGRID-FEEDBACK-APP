import { getTranslations } from 'next-intl/server';
import { apiFetch } from '@/lib/api-client';
import { saveCommercialContacts } from '@/lib/actions/b2b-engagement';
import { SubmitButton } from '@/components/ui/submit-button';

const fields = ['telephone', 'email', 'whatsapp', 'website', 'address'] as const;
type Values = Record<(typeof fields)[number], string | null>;
type Saved = Values & { version: number };

export async function BusinessContactConsent({ businessId }: { businessId: string }) {
  const t = await getTranslations('b2b.engagement');
  const own = await apiFetch<Saved>('/b2b/catalogue/contacts', { businessId, cache: 'no-store' }).catch(() => null);
  if (!own) return null;
  return <section className="grid gap-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
    <h2 className="text-xl font-semibold">{t('contactCard')}</h2>
    <p className="text-sm">{t('contactConsent')}</p>
    <form action={saveCommercialContacts} className="grid gap-4">
      <input type="hidden" name="version" value={own.version} />
      {fields.map((field) => <div key={field} className="grid gap-1.5">
        <label htmlFor={`commercial-${field}`}>{t(field)}</label>
        <input id={`commercial-${field}`} name={field} defaultValue={own[field] ?? ''} type={field === 'email' ? 'email' : field === 'website' ? 'url' : field === 'address' ? 'text' : 'tel'} className="w-full rounded-md border border-neutral-300 bg-white p-2 text-sm text-neutral-900" />
        <label className="flex gap-2">
          <input type="checkbox" name={`publish_${field}`} defaultChecked={!!own[field]} />
          {t('publishField', { field: t(field) })}
        </label>
      </div>)}
      <SubmitButton className="w-fit rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:bg-neutral-50">{t('save')}</SubmitButton>
    </form>
  </section>;
}

export async function CommercialContactCard({ businessId, ...peer }: { businessId: string } & ({ handle: string } | { partnershipId: string })) {
  const t = await getTranslations('b2b.engagement');
  const path = 'handle' in peer ? `contacts/${encodeURIComponent(peer.handle)}` : `partner-contacts/${encodeURIComponent(peer.partnershipId)}`;
  const card = await apiFetch<Values>(`/b2b/catalogue/${path}`, { businessId, cache: 'no-store' }).catch(() => null);
  if (!card) return null;
  const safeSite = card.website && /^https:\/\//i.test(card.website) ? card.website : null;
  return <section className="grid gap-2 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
    <h2 className="font-semibold">{t('contactCard')}</h2>
    <dl className="grid gap-2">{fields.map((field) => card[field] && <div key={field} className="grid gap-x-3 sm:grid-cols-[180px_1fr]">
      <dt className="text-sm">{t(field)}</dt>
      <dd className="min-w-0 break-all"><bdi>{field === 'website' && safeSite
        ? <a href={safeSite} target="_blank" rel="noopener noreferrer" className="underline">{safeSite}</a>
        : card[field]}</bdi></dd>
    </div>)}</dl>
  </section>;
}
