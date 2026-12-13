import { createFormatter, createTranslator } from 'next-intl';
import platformEn from '../../../../messages/en/platform.json';
import platformAr from '../../../../messages/ar/platform.json';
import b2bEn from '../../../../messages/en/b2b.json';
import b2bAr from '../../../../messages/ar/b2b.json';

type ModerationNamespace = 'platform.communityModeration' | 'platform.nav' | 'platform.auditLog.filters' | 'b2b.moderation';

export function moderationIntl(getLocale: () => string) {
  return {
    getTranslations: async (namespace: ModerationNamespace) => {
      const locale = getLocale();
      return createTranslator({
        locale, namespace, messages: locale === 'ar'
          ? { platform: platformAr, b2b: b2bAr }
          : { platform: platformEn, b2b: b2bEn },
      });
    },
    getFormatter: async () => createFormatter({ locale: getLocale(), timeZone: 'UTC' }),
  };
}
