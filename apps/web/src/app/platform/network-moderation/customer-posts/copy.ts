/**
 * HFR-11-R05: staff-facing copy for the customer-post moderation screen. English only, like the other Platform Console moderation screens: the
 * reviewed locale catalogues are digest-locked, so new strings go through the translation process (recorded in the HFR-11 register) and are not
 * added to the message files in this block. One module, so routing them through next-intl later is a mechanical change.
 */
export const copy = {
  title: 'Customer posts',
  sections: 'Customer post moderation sections',
  tabs: { pending: 'Pending review', published: 'Published', reports: 'Reports' },
  auditHistory: 'Audit history',
  language: 'Language', allLanguages: 'All languages', contentType: 'Content type', allContent: 'All content',
  kinds: { post: 'Posts', comment: 'Comments', review: 'Reviews', response: 'Responses', status: 'Posts' } as Readonly<Record<string, string>>,
  apply: 'Apply filter', previous: 'Previous page', next: 'Next page', page: (n: number) => `Page ${n}`,
  noPending: 'No customer posts are waiting for review.', noPublished: 'No published customer posts match.', noReports: 'No open reports match.',
  loadError: 'This list could not be loaded. It is not empty. Reload the page to retry.',
  listPending: 'Posts waiting for review, oldest first', listPublished: 'Published customer posts, newest first', listReports: 'Open reports, oldest first',
  revision: (n: number) => `Revision ${n}`, submitted: (d: string) => `Submitted ${d}`, publishedOn: (d: string) => `Published ${d}`, localeLabel: (l: string) => `Language: ${l}`,
  reasonLabel: 'Reason', chooseReason: 'Choose a reason', approve: 'Approve and publish', reject: 'Reject', remove: 'Remove post', dismiss: 'Dismiss report', removeContent: 'Remove content',
  confirmAction: 'Confirm this action', reportReason: 'Report reason', reportNote: "Reporter's note", openReports: (n: number) => `Open reports on this content: ${n}`,
  reportersHidden: 'Reporters are never identified.', unavailableContent: 'The reported content is no longer available.',
} as const;
