'use client';

import { useLanguagePreview } from './language-runtime-context';
import { LanguageSelector } from './language-selector';

/** Staff, cashier and platform QA expose the same selector only in local preview. */
export function PreviewLanguageSelector() {
  return useLanguagePreview() ? <LanguageSelector className="w-full max-w-44" /> : null;
}
