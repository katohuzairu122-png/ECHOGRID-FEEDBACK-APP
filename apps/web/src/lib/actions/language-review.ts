'use server';

import { qualityAnonymousReportInputSchema } from '@echo-grid-feedback/shared-types';
import { ApiError } from '@/lib/api-client';
import { publicApiFetch } from '@/lib/public-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { isQualityReportsPanelEnabled } from '@/lib/quality-report';
import { loadMessages } from '@/i18n/load-messages';
import { isReviewableLocale, reviewRows } from '@/lib/language-review';

export type LanguageSuggestionState = { ok?: 'sent' | 'duplicate'; error?: 'invalid' | 'unavailable' | 'limit' };

/**
 * Public language review: one suggested correction becomes one ANONYMOUS "wrong translation" report through the existing public report route (same
 * contract, same limits, no identity, no reply). The locale and the key are checked against the real catalogue on the server, never trusted from the form.
 */
export async function submitLanguageSuggestionAction(_previous: LanguageSuggestionState, form: FormData): Promise<LanguageSuggestionState> {
  if (!isQualityReportsPanelEnabled()) return { error: 'unavailable' };
  if (String(form.get('website') ?? '').trim() !== '') return { ok: 'sent' };
  const locale = String(form.get('locale') ?? '');
  const key = String(form.get('key') ?? '');
  const suggestion = String(form.get('suggestion') ?? '').trim().slice(0, 300);
  const note = String(form.get('note') ?? '').trim().slice(0, 150);
  if (!isReviewableLocale(locale) || suggestion.length < 1) return { error: 'invalid' };
  try {
    const [english, translated] = await Promise.all([loadMessages('en'), loadMessages(locale)]);
    if (!reviewRows(english, translated).some((r) => r.key === key)) return { error: 'invalid' };
    const parsed = qualityAnonymousReportInputSchema.safeParse({
      category: 'WRONG_TRANSLATION',
      description: `Suggested correction for ${key}: ${suggestion}${note ? `\nNote: ${note}` : ''}`,
      context: { route: '/language-review', locale, translationKey: key, deviceCategory: 'unknown' },
    });
    if (!parsed.success) return { error: 'invalid' };
    const result = await publicApiFetch<{ duplicate: boolean }>('/public-quality-reports', { method: 'POST', body: JSON.stringify(parsed.data) });
    return { ok: result.duplicate ? 'duplicate' : 'sent' };
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError) {
      if (error.status === 429) return { error: 'limit' };
      if (error.status === 400) return { error: 'invalid' };
    }
    return { error: 'unavailable' };
  }
}
