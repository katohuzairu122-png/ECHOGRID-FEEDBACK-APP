import 'server-only';
import { notFound } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';

/** I18N-GOV-02C and 02E/02F: the web controls. Disabled unless exactly "true" and absent from every committed Worker config; the Owner activates each together with its API control. */
export const isTranslationNoticeWebEnabled = (): boolean => process.env.TRANSLATION_NOTICE_ENABLED === 'true';
export const isTranslationGovernanceWebEnabled = (): boolean => process.env.TRANSLATION_GOVERNANCE_ENABLED === 'true';
/** Pages of the translation workspace answer a plain 404 while the control is off. */
export function requireTranslationGovernanceEnabled(): void { if (!isTranslationGovernanceWebEnabled()) notFound(); }

export type { GovernanceLanguage, GovernanceOverview, CorrectionItem, CorrectionList, CorrectionDetail } from './translation-governance-types';

/** Returns null when the API is unavailable; an authorization or control refusal is a 404 page. */
export async function loadGovernance<T>(path: string): Promise<T | null> {
  try { return await apiFetch<T>(path, { cache: 'no-store' }); } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) notFound();
    if (!(error instanceof ApiError)) throw error;
    return null;
  }
}
