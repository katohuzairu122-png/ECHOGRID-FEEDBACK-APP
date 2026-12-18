import { BATCH_2_DRAFT_LOCALES, INTENDED_UI_LOCALES, type InterfaceLocale } from '@echo-grid-feedback/shared-types';
import type { LegalDocumentSlug } from '../db/schema/legal-documents';
import { PRELAUNCH_LEGAL_PREVIEW } from './prelaunch-legal-preview';
import { LOCALIZED_CATALOGUE_SOURCES } from './prelaunch-localized-catalogues';

export type LocalizedLegalCatalogue = Readonly<Record<LegalDocumentSlug, { readonly title: string; readonly body: string }>>;

/**
 * MASTER-03B: internal, provisional localizations of the 14 provisional legal documents. English is the authoritative source
 * (`prelaunch-legal-preview.ts`). Every other catalogue is an AI-assisted DRAFT: never professionally certified, never legally reviewed, never
 * publishable through the Legal Center (the body keeps the provisional banner, which the Legal Center refuses to publish). The 12 Batch 2 languages are
 * machine-drafted exactly as their interface text is; none is classified as reviewed.
 */
const REGISTERED: Partial<Record<InterfaceLocale, LocalizedLegalCatalogue>> = {};

export function registerLocalizedLegalCatalogue(locale: InterfaceLocale, catalogue: LocalizedLegalCatalogue): void {
  REGISTERED[locale] = catalogue;
}

for (const [locale, catalogue] of LOCALIZED_CATALOGUE_SOURCES) registerLocalizedLegalCatalogue(locale, catalogue);

export const LEGAL_PREVIEW_LOCALES: readonly InterfaceLocale[] = INTENDED_UI_LOCALES;
export const RTL_LEGAL_LOCALES: readonly string[] = ['ar', 'ur'];
export const MACHINE_DRAFT_LOCALES: readonly string[] = [...BATCH_2_DRAFT_LOCALES];

export function localizedLegalCatalogue(locale: InterfaceLocale): LocalizedLegalCatalogue | null {
  return locale === 'en' ? PRELAUNCH_LEGAL_PREVIEW : (REGISTERED[locale] ?? null);
}

export function localizedLegalLocalesAvailable(): InterfaceLocale[] {
  return LEGAL_PREVIEW_LOCALES.filter((l) => localizedLegalCatalogue(l) !== null);
}

/** What the console must state beside every localized preview: the provenance, never an implied certification. */
export function localizationProvenance(locale: InterfaceLocale): 'authoritative_source' | 'machine_assisted_draft' {
  return locale === 'en' ? 'authoritative_source' : 'machine_assisted_draft';
}
