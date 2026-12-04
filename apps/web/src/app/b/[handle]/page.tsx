import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { HomeLogoLink, Logo } from '@/components/brand';
import { HoursList } from '@/components/public-profile/hours-list';
import { PublicProgrammeCard } from '@/components/public-profile/programme-card';
import styles from '@/components/public-profile/profile.module.css';
import { ApiError } from '@/lib/api-error';
import { publicApiFetch } from '@/lib/public-api-client';
import { publicMediaUrl } from '@/lib/public-media';
import { PUBLIC_PROFILE_HANDLE_PATTERN, type PublicBusinessProfile } from '@/lib/public-business-profile';

/** Built per request: the profile comes from the API, which must not be called while the site is being built. */
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ handle: string }> };

const SOCIAL_LABEL: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', x: 'X', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn' };

async function load(handle: string, locale: string): Promise<PublicBusinessProfile | 'unavailable' | null> {
  if (!PUBLIC_PROFILE_HANDLE_PATTERN.test(handle)) return null;
  try {
    return await publicApiFetch<PublicBusinessProfile>(`/public/businesses/${handle}?locale=${encodeURIComponent(locale)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    return 'unavailable';
  }
}

/** A stable, decorative hue per profile so every business without a cover image still gets its own look (never a claim about the business). */
function hueOf(handle: string): number {
  let h = 0;
  for (const ch of handle) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { handle } = await params;
  const profile = await load(handle, await getLocale());
  if (!profile || profile === 'unavailable') return { title: 'Tentaship', robots: { index: false } };
  return { title: profile.name, description: profile.summary ?? undefined };
}

/**
 * A11 public profile: the business's cover, logo and identity, a prominent Join action, its published loyalty programme card, about, hours,
 * locations and approved contact and social links. Reads only the existing public directory (`GET /public/businesses/:handle`); shows nothing
 * private. The verified badge appears only when the API reports a current platform verification (OD-33) and is gone the moment it is lost. Joining is never created here: it starts from the business's
 * own QR code and the customer's consent (existing /loyalty/join and /loyalty/:token flows). Missing images fall back to a generated cover and an
 * initial badge.
 */
export default async function PublicBusinessProfilePage({ params }: Params) {
  const { handle } = await params;
  const locale = await getLocale();
  const t = await getTranslations('landing.lp.profilePage');
  const profile = await load(handle, locale);
  if (profile === null) notFound();

  if (profile === 'unavailable') {
    return (
      <main className="flex min-h-screen flex-col items-center gap-6 bg-neutral-50 px-4 py-8">
        <HomeLogoLink iconSize={40} />
        <p role="status" className="w-full max-w-2xl rounded-md bg-white p-6 text-neutral-700 shadow-sm">{t('unavailable')}</p>
      </main>
    );
  }

  const hue = hueOf(profile.handle);
  const coverUrl = publicMediaUrl(profile.coverAssetId);
  const logoUrl = publicMediaUrl(profile.logoAssetId);
  const initial = Array.from(profile.name.trim())[0]?.toUpperCase() ?? '•';
  const place = [profile.city, profile.countryCode].filter(Boolean).join(', ');
  const hours = profile.hours ?? [];
  const social = profile.social ?? [];
  const contact = profile.contact ?? { email: null, phone: null };
  const hasContact = Boolean(contact.email || contact.phone || social.length > 0 || profile.websiteUrl);
  const joinHref = `/loyalty/join?q=${encodeURIComponent(profile.name)}`;
  const joinClass = `${styles.cta} inline-flex min-h-12 items-center justify-center rounded-full bg-brand-700 px-7 py-3 text-base font-semibold text-white hover:bg-brand-800`;
  const card = 'rounded-2xl bg-white p-6 shadow-sm ring-1 ring-neutral-100';
  let step = 0;
  const rise = () => ({ ['--i' as string]: step++ });

  return (
    <main className="min-h-screen bg-neutral-50 pb-24 sm:pb-12" data-testid="public-profile">
      <header className="relative">
        <div
          className="relative h-48 w-full overflow-hidden sm:h-64 lg:h-72"
          style={{ background: `linear-gradient(135deg, hsl(${hue} 55% 28%), hsl(${(hue + 50) % 360} 60% 42%))` }}
          data-testid="profile-cover"
        >
          {coverUrl ? (
            <img src={coverUrl} alt="" className={`${styles.cover} h-full w-full object-cover`} />
          ) : (
            <svg aria-hidden="true" className={`${styles.cover} absolute inset-0 h-full w-full opacity-20`} viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice">
              <circle cx="60" cy="40" r="90" fill="#fff" /><circle cx="360" cy="170" r="120" fill="#fff" /><circle cx="230" cy="20" r="40" fill="#fff" />
            </svg>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
          <Link href="/" aria-label="Tentaship home" className="absolute start-4 top-4 rounded-full bg-white/90 px-3 py-1.5 backdrop-blur"><Logo variant="horizontal" iconSize={24} /></Link>
        </div>
        <div className="mx-auto -mt-14 flex w-full max-w-4xl flex-col gap-4 px-4 sm:-mt-16 sm:flex-row sm:items-start sm:px-8">
          <div className={`${styles.logo} flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-3xl border-4 border-white bg-white text-4xl font-bold text-white shadow-lg sm:h-32 sm:w-32`}
            style={{ background: logoUrl ? '#fff' : `linear-gradient(135deg, hsl(${hue} 60% 38%), hsl(${(hue + 40) % 360} 65% 52%))` }} data-testid="profile-logo">
            {logoUrl ? (
              <img src={logoUrl} alt={t('logoAlt', { name: profile.name })} className="h-full w-full object-contain p-2" />
            ) : (
              <span aria-hidden="true">{initial}</span>
            )}
          </div>
          <div className="flex-1 pb-1 sm:pt-[4.75rem]">
            <h1 dir="auto" className={`${styles.rise} text-3xl font-bold text-neutral-900 sm:text-4xl`} style={rise()}>{profile.name}</h1>
            <div className={`${styles.rise} mt-2 flex flex-wrap items-center gap-2 text-sm text-neutral-600`} style={rise()}>
              {profile.verification?.status === 'verified' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 font-medium text-emerald-800" data-testid="verified-badge" title={t('verifiedHint')}>
                  <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor"><path fillRule="evenodd" d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0L3.3 9.7a1 1 0 1 1 1.4-1.4l3.8 3.8 6.8-6.8a1 1 0 0 1 1.4 0Z" clipRule="evenodd" /></svg>
                  {t('verifiedBadge')}
                </span>
              ) : null}
              {profile.category ? <span className="rounded-full bg-brand-50 px-3 py-1 font-medium text-brand-800">{profile.category.name}</span> : null}
              {place ? <span>{place}</span> : null}
            </div>
          </div>
          {profile.joinable ? (
            <div className={`${styles.rise} hidden sm:block sm:pt-[4.75rem]`} style={rise()}>
              <Link href={joinHref} className={joinClass}>{t('joinCta')}</Link>
            </div>
          ) : null}
        </div>
      </header>

      <div className="mx-auto mt-6 flex w-full max-w-4xl flex-col gap-5 px-4 sm:px-8">
        {profile.summary ? <p dir="auto" className={`${styles.rise} text-lg text-neutral-700`} style={rise()}>{profile.summary}</p> : null}

        {profile.programme ? (
          <section aria-labelledby="pp-programme" className={styles.rise} style={rise()}>
            <h2 id="pp-programme" className="mb-3 text-lg font-semibold text-neutral-900">{t('programmeTitle')}</h2>
            <PublicProgrammeCard programme={profile.programme} businessName={profile.name} />
          </section>
        ) : null}

        <div className="grid gap-5 md:grid-cols-2">
          {profile.description ? (
            <section aria-labelledby="pp-about" className={`${styles.rise} ${card} md:col-span-2`} style={rise()}>
              <h2 id="pp-about" className="text-lg font-semibold text-neutral-900">{t('about')}</h2>
              <p dir="auto" className="mt-2 whitespace-pre-line text-neutral-700">{profile.description}</p>
            </section>
          ) : null}
          {hours.length > 0 ? (
            <section aria-labelledby="pp-hours" className={`${styles.rise} ${card}`} style={rise()}>
              <h2 id="pp-hours" className="mb-2 text-lg font-semibold text-neutral-900">{t('hours')}</h2>
              <HoursList hours={hours} />
            </section>
          ) : null}
          {profile.locations.length > 0 ? (
            <section aria-labelledby="pp-locations" className={`${styles.rise} ${card}`} style={rise()}>
              <h2 id="pp-locations" className="mb-2 text-lg font-semibold text-neutral-900">{t('locations')}</h2>
              <ul className="space-y-3">
                {profile.locations.map((l, index) => (
                  <li key={`${l.label}-${index}`} dir="auto" className="flex gap-3">
                    <span aria-hidden="true" className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-brand-600" />
                    <span>
                      <span className="block font-medium text-neutral-900">{l.label}</span>
                      <span className="block text-sm text-neutral-600">{[l.streetAddress, l.city, l.region, l.countryCode].filter(Boolean).join(', ')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {hasContact ? (
            <section aria-labelledby="pp-contact" className={`${styles.rise} ${card} md:col-span-2`} style={rise()}>
              <h2 id="pp-contact" className="mb-3 text-lg font-semibold text-neutral-900">{t('contact')}</h2>
              <div className="flex flex-wrap gap-2">
                {contact.phone ? <a className={`${styles.pill} rounded-full bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-200`} href={`tel:${contact.phone}`}>{t('call')}: <span dir="ltr">{contact.phone}</span></a> : null}
                {contact.email ? <a className={`${styles.pill} rounded-full bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-200`} href={`mailto:${contact.email}`}>{t('email')}: {contact.email}</a> : null}
                {profile.websiteUrl && /^https:\/\//i.test(profile.websiteUrl) ? (
                  <a className={`${styles.pill} rounded-full bg-brand-50 px-4 py-2 text-sm font-medium text-brand-800 hover:bg-brand-100`} href={profile.websiteUrl} target="_blank" rel="noopener noreferrer nofollow">{t('website')}</a>
                ) : null}
                {social.filter((s) => /^https:\/\//i.test(s.url)).map((s) => (
                  <a key={s.platform} className={`${styles.pill} rounded-full bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-200`} href={s.url} target="_blank" rel="noopener noreferrer nofollow">{SOCIAL_LABEL[s.platform] ?? s.platform}</a>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <section aria-labelledby="pp-join" className={`${styles.rise} ${card}`} style={rise()}>
          <h2 id="pp-join" className="text-lg font-semibold text-neutral-900">{t('joinTitle')}</h2>
          <p className="mt-1 text-sm text-neutral-600">{profile.joinable ? t('joinBody') : t('joinUnavailable')}</p>
          <p className="mt-3 text-xs text-neutral-500">{t('privacyNote')}</p>
        </section>
      </div>

      {profile.joinable ? (
        <div className="fixed inset-x-0 bottom-0 z-10 border-t border-neutral-200 bg-white/95 p-3 backdrop-blur sm:hidden">
          <Link href={joinHref} className={`${joinClass} w-full`} data-testid="join-bar">{t('joinCta')}</Link>
        </div>
      ) : null}
    </main>
  );
}
