import { notFound } from 'next/navigation';
import { getOwnProfile, safeCursor, searchPeople, suggestPeople, type Loaded, type PersonDto } from '@/lib/community-social';
import { PeopleView } from './people-view';

/** Community > People: own profile, search, suggestions, follow and block. A 404 from the API (control off) means the section does not exist. */
export default async function PeoplePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const profile = await getOwnProfile();
  if (profile.status === 'off') notFound();
  const sp = await searchParams;
  const raw = sp.q;
  const rc = safeCursor(sp.rc); const sc = safeCursor(sp.sc);
  const q = (typeof raw === 'string' ? raw : '').trim().slice(0, 60);
  const own = profile.status === 'ready' ? profile.data : { displayName: null, bio: null, discoverable: false };
  const none: Loaded<{ items: PersonDto[]; nextCursor: string | null }> = { status: 'ready', data: { items: [], nextCursor: null } };
  const [results, suggestions] = await Promise.all([q ? searchPeople(q, rc) : Promise.resolve(null), own.displayName ? suggestPeople(sc) : Promise.resolve(none)]);
  return <PeopleView profile={own} query={q} results={results} suggestions={suggestions} />;
}
