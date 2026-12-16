/** B2B-ACTIVATION-01: one row of GET /platform/b2b/terms, and the lifecycle stage the console shows for it. */
export type TermsEvent = {
  id: string;
  eventType: 'draft_created' | 'submitted' | 'approved' | 'rejected';
  reason: string | null;
  createdAt: string;
};
export type TermsVersionRow = {
  id: string;
  version: string;
  termsDigest: string;
  state: 'draft' | 'active' | 'retired';
  effectiveAt: string | null;
  retiredAt: string | null;
  createdAt: string;
  authoredByUserId: string | null;
  termsText: string | null;
  events: TermsEvent[];
};
export type TermsStage = 'draft' | 'submitted' | 'approved' | 'rejected' | 'active' | 'retired';

/** The stored state wins for active/retired; a draft's stage comes from its append-only review evidence. */
export function termsStage(row: Pick<TermsVersionRow, 'state' | 'events'>): TermsStage {
  if (row.state !== 'draft') return row.state;
  const types = new Set(row.events.map((event) => event.eventType));
  if (types.has('rejected')) return 'rejected';
  if (types.has('approved')) return 'approved';
  if (types.has('submitted')) return 'submitted';
  return 'draft';
}
