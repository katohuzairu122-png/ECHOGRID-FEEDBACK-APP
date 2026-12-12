import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import type { PublicProfileState } from '@/lib/business-public-profile-types';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

export const dynamic = 'force-dynamic';

/**
 * BP-01: owner preview of the SAVED DRAFT as customers would see it once approved. It reads only the owner's own
 * GET /business-profile (business-wide access plus profile:edit enforced by the API) and shows exactly the fields the
 * public profile can show: name, summary, description, places, hours, links and the contact details the owner chose to
 * publish. It is clearly marked as not public and never reads another business or any customer data.
 */
export default async function PublicProfilePreviewPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const t = await getTranslations('dashboard.publicProfile');

  let state: PublicProfileState | null = null;
  try {
    state = await apiFetch<PublicProfileState>('/business-profile', { businessId: business.id });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
  }
  const back = <p className="text-sm"><Link href="/dashboard/profile/public" className="underline underline-offset-4">{t('previewBack')}</Link></p>;
  const draft = state?.open?.input;
  if (!state || !draft) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold text-neutral-900">{t('previewTitle')}</h1>
        <p role="status" className="text-sm text-neutral-700">{state ? t('previewEmpty') : t('unavailable')}</p>
        {back}
      </div>
    );
  }

  const text = draft.translations.find((x) => x.locale === (business.defaultLocale ?? 'en')) ?? draft.translations[0];
  const pres = draft.presentation ?? null;
  const contact = [pres?.contact?.email, pres?.contact?.phone].filter(Boolean) as string[];
  return (
    <div className="flex flex-col gap-6" data-testid="profile-preview">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('previewTitle')}</h1>
        <p className="text-sm text-neutral-500">{t('previewNote')}</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            {text?.displayName ?? business.name}
            <Badge variant="neutral">{t(state.readiness ? `stage.${state.readiness.stage}` : 'state.unpublished')}</Badge>
          </CardTitle>
          {text?.summary ? <CardDescription>{text.summary}</CardDescription> : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {text?.description ? <p className="whitespace-pre-line text-sm text-neutral-800">{text.description}</p> : null}
          {draft.locations.length > 0 ? (
            <section aria-labelledby="pv-loc">
              <h2 id="pv-loc" className="text-sm font-semibold text-neutral-900">{t('previewLocations')}</h2>
              <ul className="mt-1 text-sm text-neutral-700">
                {draft.locations.map((l, i) => (
                  <li key={i}>{[l.label, l.streetAddress, l.city, l.region, l.countryCode].filter(Boolean).join(', ')}</li>
                ))}
              </ul>
            </section>
          ) : null}
          {pres?.hours && pres.hours.length > 0 ? (
            <section aria-labelledby="pv-hours">
              <h2 id="pv-hours" className="text-sm font-semibold text-neutral-900">{t('previewHours')}</h2>
              <ul className="mt-1 text-sm text-neutral-700">
                {pres.hours.map((h) => (
                  <li key={h.day}>{t(`days.${h.day}`)}: {h.closed ? t('closedLabel') : (h.intervals ?? []).map((iv) => `${iv.open}–${iv.close}`).join(', ')}</li>
                ))}
              </ul>
            </section>
          ) : null}
          {contact.length > 0 || draft.websiteUrl ? (
            <section aria-labelledby="pv-contact">
              <h2 id="pv-contact" className="text-sm font-semibold text-neutral-900">{t('previewContact')}</h2>
              <ul className="mt-1 text-sm text-neutral-700">
                {contact.map((c) => <li key={c}>{c}</li>)}
                {draft.websiteUrl ? <li>{t('previewWebsite')}: {draft.websiteUrl}</li> : null}
              </ul>
            </section>
          ) : null}
          {pres?.social && pres.social.length > 0 ? (
            <section aria-labelledby="pv-social">
              <h2 id="pv-social" className="text-sm font-semibold text-neutral-900">{t('previewSocial')}</h2>
              <ul className="mt-1 text-sm text-neutral-700">
                {pres.social.map((s) => <li key={s.platform}>{t(`platforms.${s.platform}`)}: {s.url}</li>)}
              </ul>
            </section>
          ) : null}
        </CardContent>
      </Card>
      {back}
    </div>
  );
}
