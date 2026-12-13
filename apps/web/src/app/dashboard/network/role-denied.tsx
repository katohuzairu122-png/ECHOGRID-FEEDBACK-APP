import { getTranslations } from 'next-intl/server';

/** Presentation only: callers must enforce their existing b2b:view check first. */
export async function BusinessNetworkRoleDenied() {
  const t = await getTranslations('dashboard.restricted');
  return <p role="alert">{t('forbiddenTitle')}</p>;
}
