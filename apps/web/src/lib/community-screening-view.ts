import {
  SCREENING_CHECK_IDS, SCREENING_REASON_CODES, SCREENING_STATUSES, SCREENING_VERDICTS,
  type ScreeningCheckId, type ScreeningCheckResult, type ScreeningReasonCode, type ScreeningResult, type ScreeningStatus, type ScreeningVerdict,
} from '@echo-grid-feedback/shared-types';

/**
 * COMMUNITY-SCREEN-01C: view model for the live Community Rules Checker in My Posts. The API's answer is the only result: this module accepts
 * exactly the documented shape (anything else is "unavailable", never a pass) and maps it to display data. It computes no verdict, and nothing
 * here can publish, approve or submit a post. Manual platform approval is unchanged.
 */
export const SCREENING_DEBOUNCE_MS = 600;

export type ScreeningPreviewState =
  | { state: 'ready'; result: ScreeningResult }
  /** The control is closed (the API answers 404) or the role may not use it: the panel is simply not shown. */
  | { state: 'closed' }
  /** Timeout, error or an answer that is not the documented shape. Never shown as a pass. */
  | { state: 'unavailable' };

const has = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value);

function parseCheck(value: unknown): ScreeningCheckResult | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (!has(SCREENING_CHECK_IDS, v.id) || !has(SCREENING_STATUSES, v.status) || typeof v.applicable !== 'boolean') return null;
  if (v.reasonCode !== undefined && !has(SCREENING_REASON_CODES, v.reasonCode)) return null;
  if (v.ruleId !== undefined && typeof v.ruleId !== 'string') return null;
  return { id: v.id, status: v.status, applicable: v.applicable, ...(v.reasonCode !== undefined ? { reasonCode: v.reasonCode } : {}) };
}

/** Strict parser for the preview answer. Every check id must appear exactly once; an incomplete or unknown shape is rejected. */
export function parseScreeningResult(value: unknown): ScreeningResult | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.policyVersion !== 'string' || !has(SCREENING_VERDICTS, v.verdict) || !Array.isArray(v.checks)) return null;
  const checks = v.checks.map(parseCheck);
  if (checks.some((c) => c === null)) return null;
  const parsed = checks as ScreeningCheckResult[];
  if (new Set(parsed.map((c) => c.id)).size !== SCREENING_CHECK_IDS.length || parsed.length !== SCREENING_CHECK_IDS.length) return null;
  const p = v.progress as Record<string, unknown> | undefined;
  if (!p || typeof p.passed !== 'number' || typeof p.total !== 'number' || !Number.isInteger(p.passed) || !Number.isInteger(p.total) || p.passed < 0 || p.total < p.passed) return null;
  return { policyVersion: v.policyVersion, checks: parsed, verdict: v.verdict, progress: { passed: p.passed, total: p.total } };
}

export interface ScreeningCheckView {
  id: ScreeningCheckId;
  status: ScreeningStatus;
  /** Message key under `businessCommunity.posts.screening.reasons` for the instruction, or null for a pass or an unexplained pending check. */
  reasonCode: ScreeningReasonCode | null;
}

export interface ScreeningView {
  /** Only the checks the policy applies, in the policy's order; a check that does not apply is not counted or shown. */
  checks: ScreeningCheckView[];
  verdict: ScreeningVerdict;
  passed: number;
  total: number;
  /** 0-100 for the progress bar. */
  percent: number;
  corrections: number;
}

export function viewScreening(result: ScreeningResult): ScreeningView {
  const checks = result.checks.filter((c) => c.applicable).map((c) => ({ id: c.id, status: c.status, reasonCode: c.reasonCode ?? null }));
  const total = checks.length;
  const passed = checks.filter((c) => c.status === 'passed').length;
  return {
    checks, verdict: result.verdict, passed, total, percent: total === 0 ? 0 : Math.round((passed / total) * 100),
    corrections: checks.filter((c) => c.status === 'needs_correction').length,
  };
}
