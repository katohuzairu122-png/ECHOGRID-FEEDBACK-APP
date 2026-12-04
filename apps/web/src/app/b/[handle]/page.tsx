import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { HomeLogoLink } from '@/components/brand';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { ApiError } from '@/lib/api-error';
import { publicApiFetch } from '@/lib/public-api-client';
import { PUBLIC_PROFILE_HANDLE_PATTERN, type PublicBusinessProfile } from '@/lib/public-business-profile';

/** Built per request: the profile comes from the API, which must not be called while the site is being built. */
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ handle: string }> };

async function load(handle: string, locale: string): Promise<PublicBusinessProfile | 'unavailable' | null> {
  if (!PUBLIC_PROFILE_HANDLE_PATTERN.test(handle)) return null;
  try {
    return await publicApiFetch<PublicBusinessProfile>(`/public/businesses/${handle}?locale=${encodeURIComponent(locale)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    return 'unavailable';
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { handle } = await params;
  const profile = await load(handle, await getLocale());
  if (!profile || profile === 'unavailable') return { title: 'Tentaship', robots: { index: false } };
  return { title: profile.name, description: profile.summary ?? undefined };
}

/**
 * A11-WEB-2: the public profile of a business that opted in (BDPN approved and published). Reads only the existing public directory
 * (`GET /public/businesses/:handle`); shows nothing private. Joining is never created here: it always starts from the business's own QR
 * code and the customer's consent (existing /loyalty/join and /loyalty/:token flows).
 */
export default async function PublicBusinessProfilePage({ params }: Params) {
  const { handle } = await params;
  const locale = await getLocale();
  const t = await getTranslations('landing.lp.profilePage');
  const profile = await load(handle, locale);
  if (profile === null) notFound();

  return (
    <main className="flex min-h-screen flex-col items-center gap-6 bg-neutral-50 px-4 py-8 sm:px-8">
      <HomeLogoLink iconSize={40} />
      <div className="w-full max-w-2xl">
        <Link href="/loyalty/join" className="text-sm text-brand-700 hover:underline">
          {t('back')}
        </Link>
        {profile === 'unavailable' ? (
          <p role="status" className="mt-6 rounded-md bg-white p-6 text-neutral-700 shadow-sm">
            {t('unavailable')}
          </p>
        ) : (
          <>
            <header className="mt-4">
              <h1 dir="auto" className="text-3xl font-semibold text-neutral-900">{profile.name}</h1>
              {profile.category && (
                <span className="mt-2 inline-block rounded-full bg-brand-50 px-3 py-1 text-sm text-brand-800">{profile.category.name}</span>
              )}
              {profile.summary && <p dir="auto" className="mt-3 text-neutral-700">{profile.summary}</p>}
            </header>
            {profile.description && (
              <Card className="mt-6">
                <CardHeader>
                  <CardTitle>{t('about')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p dir="auto" className="whitespace-pre-line text-neutral-700">{profile.description}</p>
                </CardContent>
              </Card>
            )}
            {profile.locations.length > 0 && (
              <Card className="mt-4">
                <CardHeader>
                  <CardTitle>{t('locations')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-3">
                    {profile.locations.map((l, index) => (
                      <li key={`${l.label}-${index}`} dir="auto">
                        <span className="font-medium text-neutral-900">{l.label}</span>
                        <span className="block text-sm text-neutral-600">
                          {[l.streetAddress, l.city, l.region, l.countryCode].filter(Boolean).join(', ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}
            {profile.websiteUrl && /^https?:\/\//i.test(profile.websiteUrl) && (
              <p className="mt-4">
                <a href={profile.websiteUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-brand-700 hover:underline">
                  {t('website')}
                </a>
              </p>
            )}
            <Card className="mt-6">
              <CardHeader>
                <CardTitle>{t('joinTitle')}</CardTitle>
                <CardDescription>{profile.joinable ? t('joinBody') : t('joinUnavailable')}</CardDescription>
              </CardHeader>
              {profile.joinable && (
                <CardContent>
                  <Link
                    href={`/loyalty/join?q=${encodeURIComponent(profile.name)}`}
                    className="inline-flex min-h-11 items-center rounded-md bg-brand-700 px-5 py-2.5 font-medium text-white hover:bg-brand-800"
                  >
                    {t('joinCta')}
                  </Link>
                </CardContent>
              )}
            </Card>
          </>
        )}
      </div>
    </main>
  );
}
