import { reasons } from './moderation';

/**
 * COMMUNITY-SCREEN-WEB-02: parsers for the platform reports and appeals queues. The API answers with codes and counts only (never post text or reporter
 * identity); anything outside the documented shape is rejected so a malformed answer is shown as "could not be loaded", never as an empty queue.
 */
export interface ReportGroup {
  postHandle: string; postState: string; businessName: string | null; urgent: boolean; reportCount: number; reasons: string[]; oldestAt: string; hiddenPending: boolean;
}
export interface AppealRow {
  id: string; filedAt: string; statement: string; businessName: string | null; postHandle: string | null; decisionKind: string; severity: string; reasonCode: string | null;
  requiredReviewer: string;
}
export interface RescreenResult { policyVersion: string; verdict: string; checks: { id: string; status: string; reasonCode: string | null }[] }

const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const str = (v: unknown): v is string => typeof v === 'string';
const rec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const date = (v: unknown): v is string => str(v) && !Number.isNaN(Date.parse(v));

export function parseReportQueue(value: unknown): ReportGroup[] | null {
  if (!Array.isArray(value)) return null;
  const out: ReportGroup[] = [];
  for (const v of value) {
    if (!rec(v) || !str(v.postHandle) || !HANDLE.test(v.postHandle) || !str(v.postState) || typeof v.urgent !== 'boolean' || typeof v.hiddenPending !== 'boolean') return null;
    if (typeof v.reportCount !== 'number' || !Number.isInteger(v.reportCount) || v.reportCount < 1 || !date(v.oldestAt)) return null;
    if (!Array.isArray(v.reasons) || v.reasons.some((r) => !str(r))) return null;
    if (v.businessName !== null && !str(v.businessName)) return null;
    out.push({ postHandle: v.postHandle, postState: v.postState, businessName: v.businessName as string | null, urgent: v.urgent, reportCount: v.reportCount, reasons: v.reasons as string[], oldestAt: v.oldestAt, hiddenPending: v.hiddenPending });
  }
  return out;
}

export function parseAppealQueue(value: unknown): AppealRow[] | null {
  if (!Array.isArray(value)) return null;
  const out: AppealRow[] = [];
  for (const v of value) {
    if (!rec(v) || !str(v.id) || !UUID.test(v.id) || !date(v.filedAt) || !str(v.statement) || !str(v.decisionKind) || !str(v.severity) || !str(v.requiredReviewer)) return null;
    for (const k of ['businessName', 'postHandle', 'reasonCode'] as const) if (v[k] !== null && v[k] !== undefined && !str(v[k])) return null;
    out.push({
      id: v.id, filedAt: v.filedAt, statement: v.statement, businessName: (v.businessName as string | null | undefined) ?? null, postHandle: (v.postHandle as string | null | undefined) ?? null,
      decisionKind: v.decisionKind, severity: v.severity, reasonCode: (v.reasonCode as string | null | undefined) ?? null, requiredReviewer: v.requiredReviewer,
    });
  }
  return out;
}

export function parseRescreen(value: unknown): RescreenResult | null {
  if (!rec(value) || !str(value.policyVersion) || !str(value.verdict) || !Array.isArray(value.checks)) return null;
  const checks: RescreenResult['checks'] = [];
  for (const c of value.checks) {
    if (!rec(c) || !str(c.id) || !str(c.status) || (c.reasonCode !== null && c.reasonCode !== undefined && !str(c.reasonCode))) return null;
    checks.push({ id: c.id, status: c.status, reasonCode: (c.reasonCode as string | null | undefined) ?? null });
  }
  return { policyVersion: value.policyVersion, verdict: value.verdict, checks };
}

export const isReasonCode = (v: unknown): v is (typeof reasons)[number] => (reasons as readonly string[]).includes(v as string);
export const isHandle = (v: string) => HANDLE.test(v);
export const isUuid = (v: string) => UUID.test(v);

export const REPORT_REASON_LABEL: Record<string, string> = {
  spam: 'Spam', harassment: 'Harassment', threat: 'Threat', scam: 'Scam', impersonation: 'Impersonation', misleading: 'Misleading', illegal: 'Illegal',
  personal_data: 'Personal data', unsafe_link: 'Unsafe link', other: 'Other',
};
export const POLICY_REASON_LABEL: Record<(typeof reasons)[number], string> = {
  hate_or_harassment: 'Hate or harassment', threats: 'Threats', sexual_content: 'Sexual content', illegal_goods_services: 'Illegal goods or services', fraud_or_scam: 'Fraud or scam',
  impersonation: 'Impersonation', personal_data: 'Personal data', misleading_claim: 'Misleading claim', competitor_disparagement: 'Competitor disparagement', unsafe_link: 'Unsafe link',
  spam_or_duplicate: 'Spam or duplicate',
};
