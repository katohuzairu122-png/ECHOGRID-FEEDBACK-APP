import { isTranslationNoticeWebEnabled } from '@/lib/translation-governance';
import { TranslationNotice } from './translation-notice';

/** Renders the notice only when the control is exactly "true". The client component decides per language, route and stored acknowledgement. */
export function TranslationNoticeMount() {
  if (!isTranslationNoticeWebEnabled()) return null;
  return <TranslationNotice />;
}
