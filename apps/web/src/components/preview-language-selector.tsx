'use client';

import { hasReleasedPriorityLocales } from '@echo-grid-feedback/shared-types/src/locale-registry';
import { useLanguagePreview } from './language-runtime-context';
import { LanguageSelector } from './language-selector';

/** Workspace selector changes only this browser, never a business or customer account. */
export function PreviewLanguageSelector({ toolbar = false }: { toolbar?: boolean } = {}) {
  return useLanguagePreview() || hasReleasedPriorityLocales() ? <LanguageSelector browserOnly compact toolbar={toolbar} /> : null;
}
