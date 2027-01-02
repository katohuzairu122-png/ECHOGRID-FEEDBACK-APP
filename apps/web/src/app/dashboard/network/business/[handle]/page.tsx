import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { BusinessNetworkRoleDenied } from '../../role-denied';
import { getActiveBusiness } from '@/lib/business';
import { apiFetch } from '@/lib/api-client';
import { getMyAccess } from '@/lib/permissions';
import { managementGate } from '@/lib/workspace-guard';
import { createB2bRequestAction, reportB2bItemAction } from '@/lib/actions/b2b';
import { CommercialContactCard } from '../../commercial-contact';
import { InquiryForm } from '../../inquiry-form';
import { SubmitButton } from '@/components/ui/submit-button';

type Profile = {
  businessId: string;
  handle: string;
  category: string | null;
  displayName: string;
  summary: string | null;
  description: string | null;
  websiteUrl: string | null;
  locations: Array<{
    label: string;
    city: string | null;
    region: string | null;
    countryCode: string | null;
  }>;
};

export default async function BusinessNetworkProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const access = await getMyAccess();
  if (!access.permissions.has('b2b:view'))
    return <BusinessNetworkRoleDenied />;
  const { handle } = await params;
  let profile: Profile;
  try {
    profile = await apiFetch<Profile>(`/b2b/directory/${encodeURIComponent(handle)}`, {
      businessId: business.id,
    });
  } catch {
    notFound();
  }
  const plan = await apiFetch<{ allowed: boolean }>('/b2b/commercial-access', { businessId: business.id }).catch(() => null);
  const [t, catalogueT, profileT, reasons, catalogue, inquiry] = await Promise.all([
    getTranslations('b2b.dashboard'),
    getTranslations('b2b.catalogue'),
    getTranslations('dashboard.publicProfile'),
    getTranslations('b2b.engagement'),
    apiFetch<{ version: number }>('/b2b/catalogue/profile', { businessId: business.id }).catch(() => null),
    apiFetch('/b2b/inquiries/preference', { businessId: business.id }).catch(() => null),
  ]);
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 p-4 md:p-8">
      <Link href="/dashboard/network" className="inline-flex items-center gap-1 self-start text-sm underline">
        <span aria-hidden="true" className="rtl:rotate-180">←</span>{catalogueT('back')}
      </Link>
      <article className="rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <h1 className="text-3xl font-semibold">{profile.displayName}</h1>
        {catalogue && <Link className="mt-3 inline-block underline" href={`/dashboard/network/catalogue/discover?handle=${encodeURIComponent(profile.handle)}`}>{catalogueT('discover')}</Link>}
        {profile.category && <p className="mt-2 text-neutral-600">{profile.category}</p>}
        {profile.summary && <p className="mt-4 text-lg">{profile.summary}</p>}
        {profile.description && <p className="mt-4 whitespace-pre-wrap">{profile.description}</p>}
        {profile.locations.length > 0 && (
          <section className="mt-5">
            <h2 className="font-semibold">{profileT('locationsTitle')}</h2>
            <ul className="mt-2 list-inside list-disc">
              {profile.locations.map((location, index) => (
                <li key={`${location.label}-${index}`}>
                  {location.label ? `${location.label} · ` : ''}
                  {[location.city, location.region, location.countryCode]
                    .filter(Boolean)
                    .join(', ')}
                </li>
              ))}
            </ul>
          </section>
        )}
        {profile.websiteUrl && (
          <p className="mt-4">
            <a
              href={profile.websiteUrl}
              rel="noopener noreferrer"
              dir="ltr"
              target="_blank"
              className="underline"
            >
              {profile.websiteUrl}
            </a>
          </p>
        )}
        {plan?.allowed && access.permissions.has('b2b:manage') && <form
          action={createB2bRequestAction.bind(null, profile.handle)}
          className="mt-6 grid gap-2"
        >
          <label htmlFor="reason">{t('requestReason')}</label>
          <textarea
            id="reason"
            name="reason"
            required
            maxLength={1000}
            className="min-h-24 rounded-md border border-neutral-300 bg-white p-3 text-sm text-neutral-900"
          />
          <SubmitButton className="justify-self-start ws-solid rounded-md px-4 py-2 text-sm font-medium">
            {t('sendRequest')}
          </SubmitButton>
        </form>}
        {plan?.allowed === false && (
          <p className="mt-4">{t('commercialLocked')} <Link href="/dashboard/billing" className="underline">{t('upgradeGrowth')}</Link></p>
        )}
        <form
          action={reportB2bItemAction.bind(
            null,
            profile.businessId,
            'business',
            profile.businessId,
          )}
          className="mt-4 flex gap-2"
        >
          <label htmlFor="report-reason" className="sr-only">
            {t('reportReason')}
          </label>
          <select
            id="report-reason"
            name="reasonCode"
            defaultValue="other"
            className="rounded-md border border-neutral-300 bg-white p-2 text-sm text-neutral-900"
          >
            <option value="spam">{reasons('reportReason.spam')}</option>
            <option value="harassment">{reasons('reportReason.harassment')}</option>
            <option value="misrepresentation">{reasons('reportReason.misrepresentation')}</option>
            <option value="unauthorized_content">{reasons('reportReason.unauthorized_content')}</option>
            <option value="other">{reasons('reportReason.other')}</option>
          </select>
          <SubmitButton className="rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:bg-neutral-50">{t('report')}</SubmitButton>
        </form>
      </article>
      {plan?.allowed && catalogue && <CommercialContactCard businessId={business.id} handle={handle} />}
      {plan?.allowed && inquiry != null && access.permissions.has('b2b:message') && <InquiryForm handle={handle} />}
    </main>
  );
}
