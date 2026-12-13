'use client';

import { hasReleasedPriorityLocales } from '@echo-grid-feedback/shared-types';
import { useLanguagePreview } from './language-runtime-context';
import { LanguageSelector } from './language-selector';

/** Workspace selector changes only this browser, never a business or customer account. */
export function PreviewLanguageSelector() {
  return useLanguagePreview() || hasReleasedPriorityLocales() ? <LanguageSelector browserOnly className="w-full max-w-44" /> : null;
}
