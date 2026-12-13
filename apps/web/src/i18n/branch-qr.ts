import { createTranslator } from 'next-intl';
import type feedbackSource from '../../messages/en/feedback.json';
import type { loadMessages } from './load-messages';

/** Reuse the QR landing page's explicitly selected catalogue, not the root request locale. */
export function createBranchQrTranslator(locale: string, messages: Awaited<ReturnType<typeof loadMessages>>) {
  return createTranslator({
    locale,
    messages: { feedback: messages.feedback as typeof feedbackSource },
    namespace: 'feedback.branchQr',
  });
}
