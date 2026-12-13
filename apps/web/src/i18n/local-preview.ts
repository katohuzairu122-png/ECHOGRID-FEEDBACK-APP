import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';
import { selectRuntimeLocale } from './runtime-locales';

/** Both the release runtime and any public preview deployments stay shut. */
export function isLocalLanguagePreview(environment: string | undefined, flag: string | undefined, host: string | null): boolean {
  return environment === 'development' && flag === 'true' &&
    /^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/.test(host ?? '');
}

/** Local only; never configure this in a hosted environment. */
export const canPreviewLanguages = cache(async (): Promise<boolean> => {
  if (process.env.NODE_ENV !== 'development' || process.env.TENTASHIP_I18N_LOCAL_PREVIEW !== 'true') return false;
  return isLocalLanguagePreview(process.env.NODE_ENV, process.env.TENTASHIP_I18N_LOCAL_PREVIEW, (await headers()).get('host'));
});

export const readLocalPreviewLocale = cache(async () => {
  if (!(await canPreviewLanguages())) return null;
  return selectRuntimeLocale((await cookies()).get(LOCALE_COOKIE)?.value, true);
});
