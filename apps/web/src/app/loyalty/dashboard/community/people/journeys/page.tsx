import { resolveExistingContentLocale } from '@echo-grid-feedback/shared-types';
import { notFound } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import { getJourneys } from '@/lib/community-social';
import { JourneysView } from './journeys-view';

export default async function JourneysPage() {
  const result = await getJourneys(resolveExistingContentLocale(await getLocale()));
  if (result.status === 'off') notFound();
  return <JourneysView result={result} />;
}
