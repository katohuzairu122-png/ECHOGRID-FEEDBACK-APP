import type { DraftLocale } from './runtime-locales';

type Messages = Record<string, unknown>;

// #871 team's operational management labels only. Keep a closed exact-leaf
// allowlist: wording for an attestation, acceptance, document body, or new
// unknown legal-admin field must not inherit preview translation permission.
const OPERATIONAL_LEGAL_LABELS: ReadonlySet<string> = new Set([
  'heading', 'documentList', 'versions', 'language', 'jurisdiction', 'version', 'status',
  'translation', 'effective', 'newDraft', 'title', 'editDraft', 'preview', 'createDraft',
  'saveDraft', 'registryLoadError', 'versionsLoadError', 'versionCaption', 'governingLanguage',
  'notSet', 'plainText', 'creating', 'saving', 'unsaved', 'untitled', 'previewEmpty',
  'versionText', 'approvalRecord', 'auditHistory', 'lifecycle',
].map((name) => 'platform.legalAdmin.' + name));

/** The legal/consent copy is not approved in any draft; use its existing English presentation. */
function isGoverningCopy(path: string): boolean {
  return /(?:^|\.)(?:\w*(?:legal|consent|terms|privacy|disclosure|responsibility)\w*|accountDeletion|selfService|leavePrompt)(?:\.|$)/i.test(path);
}

/** Shared by the composition and offline audit; does not authorize new legal translations. */
export function isProtectedDraftCopy(path: string): boolean {
  return isGoverningCopy(path) && !OPERATIONAL_LEGAL_LABELS.has(path);
}

/**
 * Overlay only declared English leaves. The independently owned shard uses
 * flat paths, the canonical shard uses nested paths. No translations or
 * arbitrary object keys are persisted by this composition.
 */
export function composeDraftMessages(english: Messages, canonical: Messages, independent: Record<string, string>): Messages {
  function walk(value: unknown, local: unknown, path: string): unknown {
    if (typeof value === 'string') {
      if (isProtectedDraftCopy(path)) return value;
      if (typeof local === 'string') return local;
      return Object.hasOwn(independent, path) && typeof independent[path] === 'string' ? independent[path] : value;
    }
    if (Array.isArray(value)) return value.map((item, index) => walk(item, Array.isArray(local) ? local[index] : undefined, `${path}.${index}`));
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [
        key,
        walk(item, local && typeof local === 'object' && Object.hasOwn(local, key) ? (local as Messages)[key] : undefined, path ? `${path}.${key}` : key),
      ]));
    }
    return value;
  }

  return walk(english, canonical, '') as Messages;
}

export async function loadDraftMessages(locale: DraftLocale, english: Messages): Promise<Messages> {
  const [canonical, independent] = (await Promise.all([
    import(`../../localization-drafts/batch-2-entry/${locale}.json`),
    import(`../../localization-drafts/batch-2-claude/${locale}.json`),
  ])) as [{ default: Messages }, { default: Record<string, string> }];
  return composeDraftMessages(english, canonical.default, independent.default);
}
