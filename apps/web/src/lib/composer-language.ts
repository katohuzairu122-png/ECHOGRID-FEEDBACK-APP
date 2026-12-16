import { resolveExistingContentLocale } from '@echo-grid-feedback/shared-types';

const CONTENT_LOCALES = ['en', 'fr', 'es', 'ar'] as const;
type ContentLocale = (typeof CONTENT_LOCALES)[number];
const isContentLocale = (value: string | null | undefined): value is ContentLocale => !!value && (CONTENT_LOCALES as readonly string[]).includes(value);

/**
 * OPS-COR-01C / PCC-OD-03 D-4: the language a composer starts in. Precedence: the user's explicit language selection (cookie), then the account/business
 * default, then the resolved interface language mapped onto the content locales. It is only the STARTING value: the composer's selector always lets the author
 * change it, and an existing revision keeps its own language. Nothing here translates or rewrites published content.
 */
export function composerStartLocale(explicit: string | null | undefined, accountDefault: string | null | undefined, resolved: string): ContentLocale {
  if (isContentLocale(explicit)) return explicit;
  if (isContentLocale(accountDefault)) return accountDefault;
  return resolveExistingContentLocale(resolved);
}
