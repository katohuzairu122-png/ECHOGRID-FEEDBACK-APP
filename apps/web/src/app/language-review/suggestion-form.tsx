'use client';

import { useActionState } from 'react';
import { submitLanguageSuggestionAction, type LanguageSuggestionState } from '@/lib/actions/language-review';

const MESSAGES: Record<string, string> = {
  sent: 'Thank you. Your suggestion was sent to the Tentaship team.',
  duplicate: 'This suggestion was already received. Thank you.',
  invalid: 'Please check the suggestion and try again.',
  limit: 'Too many suggestions right now. Please try again later.',
  unavailable: 'Suggestions are not available right now.',
};

/** One row's suggestion form. Anonymous: no name, no email, no reply. The hidden "website" field is a honeypot for bots. */
export function SuggestionForm({ locale, translationKey, dir }: { locale: string; translationKey: string; dir: 'ltr' | 'rtl' }) {
  const [state, action, pending] = useActionState<LanguageSuggestionState, FormData>(submitLanguageSuggestionAction, {});
  const outcome = state.ok ?? state.error;
  return (
    <form action={action} className="mt-3 space-y-2" aria-label={`Suggest a correction for ${translationKey}`}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="key" value={translationKey} />
      <div className="hidden" aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off" defaultValue="" /></div>
      <label className="block text-sm font-medium" htmlFor={`s-${translationKey}`}>Your suggested wording</label>
      <textarea id={`s-${translationKey}`} name="suggestion" required maxLength={300} rows={2} dir={dir}
        className="block w-full rounded-md border border-neutral-300 p-2 text-sm" />
      <label className="block text-sm font-medium" htmlFor={`n-${translationKey}`}>Note (optional)</label>
      <input id={`n-${translationKey}`} name="note" maxLength={150} className="block w-full rounded-md border border-neutral-300 p-2 text-sm" />
      <button type="submit" disabled={pending || state.ok === 'sent'} className="min-h-11 rounded-md bg-brand-700 px-4 text-sm font-medium text-white disabled:opacity-60">
        {pending ? 'Sending…' : 'Send suggestion'}
      </button>
      {outcome ? <p role="status" className="text-sm text-neutral-800">{MESSAGES[outcome]}</p> : null}
    </form>
  );
}
