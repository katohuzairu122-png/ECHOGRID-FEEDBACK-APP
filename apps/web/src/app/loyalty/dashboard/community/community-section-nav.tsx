'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import styles from './community-sections.module.css';

export const COMMUNITY_BASE_PATH = '/loyalty/dashboard/community';
export const COMMUNITY_FEED_PATH = `${COMMUNITY_BASE_PATH}/feed`;

/**
 * Section control INSIDE the single top-level Community entry: "Points & Membership" and "Feed". Real links to
 * real routes, so deep links, history and keyboard navigation work without client state; the current section
 * is exposed with aria-current. Presentation only: authorization stays in the layout and the API.
 */
export const COMMUNITY_PEOPLE_PATH = `${COMMUNITY_BASE_PATH}/people`;
type Cap = 'open' | 'off' | 'ineligible' | 'unavailable';
export type SectionCapabilities = { people: Cap; compose: Cap; notifications: Cap; journeys: Cap };
const visible = (c: Cap | undefined) => c !== undefined && c !== 'off';
export function CommunitySectionNav({ showFeed, showPeople = false, capabilities = null }: { showFeed: boolean; showPeople?: boolean; capabilities?: SectionCapabilities | null }) {
  const t = useTranslations('loyalty.customer.community.sections');
  const pathname = usePathname();
  const onFeed = pathname === COMMUNITY_FEED_PATH || pathname.startsWith(`${COMMUNITY_FEED_PATH}/`);
  // The Feed section exists only while the Network flag is on; otherwise Community is just Points & Membership and
  // no section control is rendered at all.
  const onPeople = pathname === COMMUNITY_PEOPLE_PATH || pathname.startsWith(`${COMMUNITY_PEOPLE_PATH}/`);
  // `showPeople` (legacy, all social sections together) is kept for callers that have no per-capability data; `capabilities` supersedes it.
  const caps: SectionCapabilities | null = capabilities ?? (showPeople ? { people: 'open', compose: 'open', notifications: 'open', journeys: 'open' } : null);
  const anySocial = !!caps && (visible(caps.people) || visible(caps.compose) || visible(caps.notifications) || visible(caps.journeys));
  if (!showFeed && !anySocial) return null;
  const sections = [
    { href: COMMUNITY_BASE_PATH, label: t('points'), current: !onFeed && !onPeople },
    ...(showFeed ? [{ href: COMMUNITY_FEED_PATH, label: t('feed'), current: onFeed }] : []),
    ...(caps && visible(caps.people) ? [{ href: COMMUNITY_PEOPLE_PATH, label: t('people'), current: pathname === COMMUNITY_PEOPLE_PATH }] : []),
    ...(caps && visible(caps.compose) ? [{ href: `${COMMUNITY_PEOPLE_PATH}/compose`, label: t('compose'), current: pathname.startsWith(`${COMMUNITY_PEOPLE_PATH}/compose`) }] : []),
    ...(caps && visible(caps.notifications) ? [{ href: `${COMMUNITY_PEOPLE_PATH}/notifications`, label: t('notifications'), current: pathname.startsWith(`${COMMUNITY_PEOPLE_PATH}/notifications`) }] : []),
    ...(caps && visible(caps.journeys) ? [{ href: `${COMMUNITY_PEOPLE_PATH}/journeys`, label: t('journeys'), current: pathname.startsWith(`${COMMUNITY_PEOPLE_PATH}/journeys`) }] : []),
  ];
  return (
    <nav className={styles.sectionNav} aria-label={t('label')}>
      <ul>
        {sections.map((section) => (
          <li key={section.href}>
            <Link
              href={section.href}
              className={styles.sectionLink}
              aria-current={section.current ? 'page' : undefined}
            >
              {section.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
