/**
 * COMMUNITY-SCREEN-WEB-01: the business's moderation notices (decision, rule, reasons, date, appeal availability and status), read from the API.
 * The server owns every rule, including the appeal deadline and the one-appeal limit; the parser accepts only the documented shape and never
 * computes whether an appeal is allowed (the deadline here is only used to choose a message, and the server re-checks on submission).
 */
export const NOTICE_KINDS = ['rejection', 'post_removal', 'level_change', 'appeal_outcome', 'reinstatement'] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
export const NOTICE_EFFECTS = [
  'revision_rejected', 'post_removed', 'post_removed_after_report', 'level_1', 'level_2', 'appeal_upheld', 'appeal_overturned',
  'appeal_overturned_post_restored', 'appeal_modified', 'severity_modified',
] as const;
export type NoticeEffect = (typeof NOTICE_EFFECTS)[number];

export interface BusinessNotice {
  id: string;
  kind: NoticeKind;
  reasonCode: string | null;
  effectCode: NoticeEffect;
  automatedChecksContributed: boolean;
  postHandle: string | null;
  createdAt: string;
  appealDeadlineAt: string | null;
  appealed: boolean;
  appealOutcome: 'upheld' | 'overturned' | 'modified' | null;
}

export type BusinessNotices = { state: 'ready'; notices: BusinessNotice[] } | { state: 'forbidden' } | { state: 'closed' } | { state: 'unavailable' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown): v is string => typeof v === 'string';
const OUTCOMES = ['upheld', 'overturned', 'modified'];

export function parseBusinessNotice(value: unknown): BusinessNotice | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (!str(v.id) || !UUID.test(v.id) || !str(v.createdAt) || Number.isNaN(Date.parse(v.createdAt))) return null;
  if (!str(v.kind) || !(NOTICE_KINDS as readonly string[]).includes(v.kind)) return null;
  if (!str(v.effectCode) || !(NOTICE_EFFECTS as readonly string[]).includes(v.effectCode)) return null;
  if (v.reasonCode !== null && v.reasonCode !== undefined && !str(v.reasonCode)) return null;
  if (typeof v.automatedChecksContributed !== 'boolean' || typeof v.appealed !== 'boolean') return null;
  if (v.postHandle !== null && v.postHandle !== undefined && !str(v.postHandle)) return null;
  const deadline = v.appealDeadlineAt ?? null;
  if (deadline !== null && (!str(deadline) || Number.isNaN(Date.parse(deadline)))) return null;
  const outcome = v.appealOutcome ?? null;
  if (outcome !== null && (!str(outcome) || !OUTCOMES.includes(outcome))) return null;
  return {
    id: v.id, kind: v.kind as NoticeKind, reasonCode: (v.reasonCode as string | null | undefined) ?? null, effectCode: v.effectCode as NoticeEffect,
    automatedChecksContributed: v.automatedChecksContributed, postHandle: (v.postHandle as string | null | undefined) ?? null, createdAt: v.createdAt,
    appealDeadlineAt: deadline, appealed: v.appealed, appealOutcome: outcome as BusinessNotice['appealOutcome'],
  };
}

export function parseBusinessNotices(value: unknown): BusinessNotices {
  if (!Array.isArray(value)) return { state: 'unavailable' };
  const notices = value.map(parseBusinessNotice);
  if (notices.some((n) => n === null)) return { state: 'unavailable' };
  return { state: 'ready', notices: notices as BusinessNotice[] };
}

/** The appeal affordance for one notice: derived only from what the server returned, to pick a message. The server enforces it again. */
export type AppealView = 'decided' | 'pending' | 'available' | 'expired' | 'none';
export function appealView(notice: BusinessNotice, now: number): AppealView {
  if (notice.appealOutcome) return 'decided';
  if (notice.appealed) return 'pending';
  if (!notice.appealDeadlineAt) return 'none';
  return Date.parse(notice.appealDeadlineAt) > now ? 'available' : 'expired';
}

/** The longest appeal statement the API accepts. */
export const APPEAL_MAX = 1000;
